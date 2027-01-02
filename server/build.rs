//! Generates the services and their messages from `proto/`, at the top of the repository.

use std::path::PathBuf;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    const FILES: [&str; 5] = [
        "forge/accounts/v1/accounts.proto",
        "forge/accounts/v1/owners.proto",
        "forge/live/v1/live.proto",
        "forge/repositories/v1/repositories.proto",
        "forge/reviews/v1/reviews.proto",
    ];
    println!("cargo::rerun-if-changed=../proto");
    // A migration added is a reason to compile again: they are in the program.
    println!("cargo::rerun-if-changed=migrations");
    let set = protox::Compiler::new(["../proto"])?
        .include_imports(true)
        .include_source_info(true)
        .open_files(FILES)?
        .encode_file_descriptor_set();
    let path = PathBuf::from(std::env::var("OUT_DIR")?).join("descriptors.binpb");
    std::fs::write(&path, set)?;
    connectrpc_build::Config::new()
        .descriptor_set(&path)
        .files(&FILES)
        .include_file("_forge.rs")
        .emit_register_fn(false)
        .emit_rerun_directives(false)
        .compile()?;
    Ok(())
}
