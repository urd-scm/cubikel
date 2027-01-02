//! The service `forge.live.v1.Live`: who reads a repository waits here for its next change.
//!
//! The database announces each change, so that one made by any process of the forge is heard
//! by all of them. Only a count is kept of each repository: what changed is read again by who
//! was told, as what they may read.

use std::collections::HashMap;
use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use connectrpc::{ConnectError, RequestContext, Response, ServiceRequest, ServiceResult};
use tokio::sync::{Notify, watch};

use crate::accounts::{Accounts, Answer, Client, Inner, methods};
use crate::pb::live as pb;
use crate::reviews::now_millis;

/// How long a call waits for a change.
const WAIT: Duration = Duration::from_secs(20);

/// How long before the announcements are listened to again, once they were cut.
const AGAIN: Duration = Duration::from_secs(2);

/// The changes heard of.
struct Heard {
    /// What every count starts from: higher each time some may have been missed.
    from: u64,
    /// How many of each repository since.
    of: HashMap<String, u64>,
    /// Whether the announcements are listened to.
    listening: bool,
    /// Whether the forge stops: no call waits any longer.
    stopping: bool,
}

/// The changes, as the calls wait for them.
pub(crate) struct Changes {
    heard: watch::Sender<Heard>,
    /// Told when someone waits: nothing is listened to before.
    wanted: Notify,
}

impl Default for Changes {
    fn default() -> Self {
        Self {
            // A count of an earlier run is never taken for one of this run.
            heard: watch::Sender::new(Heard {
                from: now_millis().unsigned_abs(),
                of: HashMap::new(),
                listening: false,
                stopping: false,
            }),
            wanted: Notify::new(),
        }
    }
}

impl Heard {
    fn count(&self, repository: &str) -> u64 {
        self.from + self.of.get(repository).copied().unwrap_or_default()
    }
}

impl Changes {
    /// Ends the calls that wait.
    pub(crate) fn stop(&self) {
        self.heard.send_modify(|heard| heard.stopping = true);
    }
}

/// The service.
pub struct Live(Arc<Inner>);

impl Live {
    /// The service, over what the accounts are served with.
    pub fn new(accounts: &Accounts) -> Self {
        Self(accounts.inner())
    }

    /// Counts what the database announces, for ever, once someone waits for it.
    pub async fn listen(self) {
        let changes = &self.0.changes;
        changes.wanted.notified().await;
        loop {
            let why = match self.0.store.changes().await {
                Ok(mut announced) => {
                    changes.heard.send_modify(|heard| {
                        // More than any count since: what was missed counts as a change.
                        heard.from += 1 + heard.of.values().max().copied().unwrap_or_default();
                        heard.of.clear();
                        heard.listening = true;
                    });
                    loop {
                        match announced.try_recv().await {
                            Ok(Some(change)) => changes.heard.send_modify(|heard| {
                                *heard.of.entry(change.payload().to_owned()).or_default() += 1;
                            }),
                            Ok(None) => break "the connection was lost".to_owned(),
                            Err(why) => break why.to_string(),
                        }
                    }
                }
                Err(why) => why.to_string(),
            };
            changes.heard.send_modify(|heard| heard.listening = false);
            tracing::warn!("changes are not heard of: {why}");
            tokio::time::sleep(AGAIN).await;
        }
    }
}

impl Inner {
    async fn changed(
        &self,
        client: &Client,
        ask: &pb::ChangedRequest,
    ) -> Answer<pb::ChangedResponse> {
        self.urd_of(client, &ask.repository).await?;
        self.changes.wanted.notify_one();
        let mut heard = self.changes.heard.subscribe();
        let moved = heard.wait_for(|heard| {
            heard.stopping || (heard.listening && heard.count(&ask.repository) != ask.seen)
        });
        let now = match tokio::time::timeout(WAIT, moved).await {
            Ok(Ok(heard)) => heard.count(&ask.repository),
            _ => ask.seen,
        };
        Ok(pb::ChangedResponse {
            now,
            ..Default::default()
        })
    }
}

methods! { pb::Live as pb for Live:
    changed(ChangedRequest) -> ChangedResponse: |this, client, ask| this.changed(&client, &ask);
}
