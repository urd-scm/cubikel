//! `urd-forge`: the backend of the forge.

use std::error::Error;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::{Parser, Subcommand};
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tracing::level_filters::LevelFilter;
use urd_forge::accounts::Accounts;
use urd_forge::config::Config;
use urd_forge::store::{Changed, Making, Store};
use urd_forge::{rules, secret, serve};

/// The backend of Urd's forge
#[derive(Parser)]
#[command(version, propagate_version = true)]
struct Args {
    /// The configuration file
    #[arg(long, global = true, default_value = "forge.toml")]
    config: PathBuf,
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Serve the forge, until SIGTERM or Ctrl-C
    Serve,
    /// Make an account an admin, and make the account if there is none of this name. For a
    /// forge whose admins are all gone
    Admin {
        /// The name of the account
        name: String,
    },
    /// Print the token of a link that chooses the password of an account, once
    Link {
        /// The name of the account
        name: String,
    },
}

type Done = Result<(), Box<dyn Error + Send + Sync>>;

#[tokio::main]
async fn main() -> ExitCode {
    let args = Args::parse();
    // The other commands answer a person, who has no use for what the database notes.
    let level = match args.command {
        Command::Serve => LevelFilter::INFO,
        _ => LevelFilter::WARN,
    };
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_max_level(level)
        .init();
    match run(args).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("urd-forge: {why}");
            ExitCode::FAILURE
        }
    }
}

async fn run(args: Args) -> Done {
    let config = Config::load(&args.config)?;
    let store = Store::open(&config.database).await?;
    match args.command {
        Command::Serve => serve_forge(store, &config).await,
        Command::Admin { name } => make_admin(&store, &name).await,
        Command::Link { name } => print_link(&store, &name).await,
    }
}

async fn serve_forge(store: Store, config: &Config) -> Done {
    let accounts = Accounts::new(store.clone(), config)?;
    let listener = TcpListener::bind(config.listen).await?;
    if store.is_empty().await? {
        // Not in the log, which may go to more people than who runs the forge.
        println!(
            "This forge has no account yet. The first one is its admin, and needs this code:\n\n    {}\n",
            accounts.code()
        );
    }
    tracing::info!("serving on {}", listener.local_addr()?);
    let mut terminated = signal(SignalKind::terminate())?;
    let stop = async move {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = terminated.recv() => {}
        }
    };
    serve::serve(listener, store, accounts, stop).await?;
    Ok(())
}

async fn make_admin(store: &Store, name: &str) -> Done {
    if let Changed::Done(account) = store.set_admin(None, name, true).await? {
        println!("{name} is an admin.");
        if account.disabled.is_some() {
            println!("The account is disabled: another admin enables it.");
        }
        return Ok(());
    }
    if !rules::is_name(name) || rules::is_never_given(name) {
        return Err(format!("{name:?} can't be the name of an account").into());
    }
    let making = Making::Admin {
        by: None,
        admin: true,
    };
    if store.make(name, None, making).await?.is_err() {
        return Err(format!("{name} was made at the same moment: try again").into());
    }
    println!("{name} is made, and is an admin.");
    print_link(store, name).await
}

async fn print_link(store: &Store, name: &str) -> Done {
    let account = store.account(name).await?;
    let account = account.ok_or_else(|| format!("there is no account named {name}"))?;
    let token = secret::token()?;
    store.make_link(None, account.id, &token.hash).await?;
    println!("Open this path of the forge within a day to choose the password of {name}:");
    println!("\n    /~link/{}\n", token.text);
    Ok(())
}
