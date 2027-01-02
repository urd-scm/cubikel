//! The pictures people choose. What is sent is never served: it is read under limits, and drawn
//! again at the size it is shown. Where a photo was taken, and anything hidden in the file, goes.

use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits};
use sha2::{Digest, Sha256};
use tokio::sync::Semaphore;

/// The most bytes of a file.
pub(crate) const MAX_FILE: usize = 8 * 1024 * 1024;
/// The most pixels of a side, and bytes of a picture once read: a photo of 48 million pixels
/// goes through.
const MAX_SIDE: u32 = 12_000;
const MAX_READ: u64 = 200 * 1024 * 1024;
/// From here, a picture without transparency is kept as a photo.
const MAX_PNG: usize = 400 * 1024;

/// One at a time: each may take much memory.
static DRAWING: Semaphore = Semaphore::const_new(1);

/// What a picture is for.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Use {
    /// Beside a name: a square.
    Face,
    /// At the top of a page.
    Banner,
}

/// A picture to keep.
#[derive(Clone, Debug)]
pub struct Drawn {
    pub(crate) media_type: &'static str,
    pub(crate) content: Vec<u8>,
}

impl Drawn {
    /// What its address holds, from its content.
    pub(crate) fn id(&self) -> String {
        use std::fmt::Write as _;
        let hash = Sha256::digest(&self.content);
        hash.iter().take(16).fold(String::new(), |mut id, byte| {
            let _ = write!(id, "{byte:02x}");
            id
        })
    }
}

/// Why a file is refused, in words for who sent it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, thiserror::Error)]
pub(crate) enum BadPicture {
    #[error("A picture is a PNG, JPEG, WebP or GIF file.")]
    Unknown,
    #[error("This picture is too large: 8 MB at most, and 12,000 pixels a side.")]
    Large,
    #[error("This picture can't be read. Save it again as a PNG or JPEG file.")]
    Broken,
}

/// Draws a file again for its use.
pub(crate) async fn draw(file: Vec<u8>, used: Use) -> Result<Drawn, BadPicture> {
    let _turn = DRAWING.acquire().await;
    tokio::task::spawn_blocking(move || drawn(&file, used))
        .await
        .unwrap_or(Err(BadPicture::Broken))
}

fn why(error: &image::ImageError) -> BadPicture {
    match error {
        image::ImageError::Limits(_) => BadPicture::Large,
        image::ImageError::Unsupported(_) => BadPicture::Unknown,
        _ => BadPicture::Broken,
    }
}

fn drawn(file: &[u8], used: Use) -> Result<Drawn, BadPicture> {
    if file.len() > MAX_FILE {
        return Err(BadPicture::Large);
    }
    let format = image::guess_format(file).map_err(|_| BadPicture::Unknown)?;
    let mut reader = ImageReader::with_format(Cursor::new(file), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    limits.max_alloc = Some(MAX_READ);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|error| why(&error))?;
    if decoder.total_bytes() > MAX_READ {
        return Err(BadPicture::Large);
    }
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let read = DynamicImage::from_decoder(decoder).map_err(|error| why(&error))?;
    let small = resized(&read, used, orientation);
    drop(read);

    let clear =
        small.color().has_alpha() && small.to_rgba8().pixels().any(|pixel| pixel.0[3] < 255);
    if clear || format != ImageFormat::Jpeg {
        let small = if clear {
            DynamicImage::ImageRgba8(small.to_rgba8())
        } else {
            DynamicImage::ImageRgb8(small.to_rgb8())
        };
        let mut content = Cursor::new(Vec::new());
        small
            .write_to(&mut content, ImageFormat::Png)
            .map_err(|error| why(&error))?;
        let content = content.into_inner();
        if clear || content.len() <= MAX_PNG {
            return Ok(Drawn {
                media_type: "image/png",
                content,
            });
        }
    }
    let mut content = Vec::new();
    JpegEncoder::new_with_quality(&mut content, 86)
        .encode_image(&DynamicImage::ImageRgb8(small.to_rgb8()))
        .map_err(|error| why(&error))?;
    Ok(Drawn {
        media_type: "image/jpeg",
        content,
    })
}

/// The picture upright, at the size its use needs, and never larger than it was.
fn resized(read: &DynamicImage, used: Use, orientation: Orientation) -> DynamicImage {
    let lies = matches!(
        orientation,
        Orientation::Rotate90
            | Orientation::Rotate270
            | Orientation::Rotate90FlipH
            | Orientation::Rotate270FlipH
    );
    let (wide, high) = (read.width(), read.height());
    let mut small = match used {
        Use::Face => {
            let side = wide.min(high).min(320);
            read.resize_to_fill(side, side, FilterType::CatmullRom)
        }
        Use::Banner => {
            let (most_wide, most_high) = if lies { (900, 1280) } else { (1280, 900) };
            if wide <= most_wide && high <= most_high {
                read.clone()
            } else {
                read.resize(most_wide, most_high, FilterType::CatmullRom)
            }
        }
    };
    small.apply_orientation(orientation);
    small
}

#[cfg(test)]
mod tests {
    use image::{Rgb, RgbImage, Rgba, RgbaImage};

    use super::*;

    fn file(image: &DynamicImage, format: ImageFormat) -> Vec<u8> {
        let mut content = Cursor::new(Vec::new());
        image.write_to(&mut content, format).unwrap();
        content.into_inner()
    }

    fn two_colours(wide: u32, high: u32) -> DynamicImage {
        DynamicImage::ImageRgb8(RgbImage::from_fn(wide, high, |x, _| {
            Rgb(if x < wide / 2 {
                [250, 0, 0]
            } else {
                [0, 0, 250]
            })
        }))
    }

    /// A JPEG with the orientation `turn` in its EXIF data, and a word.
    fn photo(image: &DynamicImage, turn: u8) -> Vec<u8> {
        let plain = file(image, ImageFormat::Jpeg);
        let mut exif = b"Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0".to_vec();
        exif.extend([turn, 0, 0, 0, 0, 0, 0]);
        exif.extend(b"my home");
        let size = u16::try_from(exif.len() + 2).unwrap().to_be_bytes();
        [&plain[..2], &[0xff, 0xe1], &size, &exif, &plain[2..]].concat()
    }

    fn back(drawn: &Drawn) -> DynamicImage {
        image::load_from_memory(&drawn.content).unwrap()
    }

    #[test]
    fn a_face_is_a_small_square_and_a_banner_keeps_its_shape() {
        for format in [
            ImageFormat::Png,
            ImageFormat::Jpeg,
            ImageFormat::WebP,
            ImageFormat::Gif,
        ] {
            let sent = file(&two_colours(2600, 650), format);
            let face = back(&drawn(&sent, Use::Face).unwrap());
            assert_eq!((face.width(), face.height()), (320, 320), "{format:?}");
            let banner = back(&drawn(&sent, Use::Banner).unwrap());
            assert_eq!((banner.width(), banner.height()), (1280, 320), "{format:?}");
        }
        let tiny = file(&two_colours(20, 10), ImageFormat::Png);
        assert_eq!(back(&drawn(&tiny, Use::Face).unwrap()).width(), 10);
        assert_eq!(back(&drawn(&tiny, Use::Banner).unwrap()).width(), 20);
    }

    #[test]
    fn a_photo_is_turned_upright_and_says_nothing_more() {
        let sent = photo(&two_colours(200, 100), 6);
        assert!(sent.windows(7).any(|at| at == b"my home"));
        let kept = drawn(&sent, Use::Banner).unwrap();
        assert!(!kept.content.windows(4).any(|at| at == b"Exif"));
        assert!(!kept.content.windows(7).any(|at| at == b"my home"));
        let kept = back(&kept).to_rgb8();
        assert_eq!(kept.dimensions(), (100, 200));
        assert!(kept.get_pixel(50, 10).0[0] > 200 && kept.get_pixel(50, 190).0[2] > 200);
    }

    #[test]
    fn transparency_is_kept() {
        let clear = DynamicImage::ImageRgba8(RgbaImage::from_pixel(50, 50, Rgba([1, 2, 3, 0])));
        let kept = drawn(&file(&clear, ImageFormat::Png), Use::Face).unwrap();
        assert_eq!(kept.media_type, "image/png");
        assert_eq!(back(&kept).to_rgba8().get_pixel(25, 25).0[3], 0);
    }

    #[test]
    fn what_is_no_picture_is_refused() {
        let svg = b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>";
        assert_eq!(drawn(svg, Use::Face).unwrap_err(), BadPicture::Unknown);
        let png = file(&two_colours(50, 50), ImageFormat::Png);
        assert_eq!(
            drawn(&png[..png.len() / 2], Use::Face).unwrap_err(),
            BadPicture::Broken
        );
        assert_eq!(
            drawn(&vec![0; MAX_FILE + 1], Use::Face).unwrap_err(),
            BadPicture::Large
        );
        // A small file that says it is huge is refused before it is read.
        let mut bomb = png;
        bomb[16..24].copy_from_slice(&[0, 0, 0xff, 0xff, 0, 0, 0xff, 0xff]);
        assert!(drawn(&bomb, Use::Face).is_err());
    }
}
