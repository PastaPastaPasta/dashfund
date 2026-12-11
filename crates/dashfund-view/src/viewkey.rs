use bech32::{Bech32m, Hrp};
use orchard::keys::IncomingViewingKey;

use crate::address::Network;
use crate::view::{incoming_viewing_key_from_bytes, INCOMING_VIEWING_KEY_SIZE};
use crate::Error;

const HRP_MAINNET: &str = "dashivk";
const HRP_TESTNET: &str = "tdashivk";

/// An incoming viewing key as a wallet shows it: bech32m over the key's 64 bytes, with a
/// prefix that names the network.
pub fn encode_viewing_key(network: Network, key: &IncomingViewingKey) -> String {
    let hrp = Hrp::parse(match network {
        Network::Mainnet => HRP_MAINNET,
        Network::Testnet => HRP_TESTNET,
    })
    .expect("static HRP is valid");
    bech32::encode::<Bech32m>(hrp, &key.to_bytes()).expect("a 64-byte key fits bech32m")
}

/// Reads a viewing key a person pasted: the bech32m form, or the hex of an incoming (64-byte)
/// or full (96-byte) viewing key. The network is known only for the bech32m form.
pub fn parse_viewing_key(text: &str) -> Result<(IncomingViewingKey, Option<Network>), Error> {
    let text = text.trim();
    if let Some(bytes) = decode_hex(text) {
        return incoming_viewing_key_from_bytes(&bytes).map(|key| (key, None));
    }
    let (hrp, payload) = bech32::decode(text).map_err(|_| Error::InvalidViewingKey)?;
    if bech32::encode::<Bech32m>(hrp, &payload).ok().as_deref()
        != Some(text.to_ascii_lowercase().as_str())
    {
        return Err(Error::InvalidViewingKey);
    }
    let network = match hrp.to_lowercase().as_str() {
        HRP_MAINNET => Network::Mainnet,
        HRP_TESTNET => Network::Testnet,
        _ => return Err(Error::InvalidViewingKey),
    };
    if payload.len() != INCOMING_VIEWING_KEY_SIZE {
        return Err(Error::InvalidViewingKey);
    }
    incoming_viewing_key_from_bytes(&payload).map(|key| (key, Some(network)))
}

fn decode_hex(text: &str) -> Option<Vec<u8>> {
    if text.is_empty() || text.len() % 2 != 0 || !text.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok())
        .collect()
}
