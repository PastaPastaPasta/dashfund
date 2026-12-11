use dashfund_view::address::{encode_address, Network};
use orchard::keys::{FullViewingKey, Scope, SpendingKey};
use rand::RngCore;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn main() {
    let network = match std::env::args().nth(1).as_deref() {
        Some("mainnet") => Network::Mainnet,
        _ => Network::Testnet,
    };
    let spending_key = loop {
        let mut bytes = [0u8; 32];
        rand::rngs::OsRng.fill_bytes(&mut bytes);
        if let Some(key) = Option::<SpendingKey>::from(SpendingKey::from_bytes(bytes)) {
            break key;
        }
    };
    let fvk = FullViewingKey::from(&spending_key);
    let ivk = fvk.to_ivk(Scope::External);
    println!("spending_key={}", hex(spending_key.to_bytes()));
    println!("full_viewing_key={}", hex(&fvk.to_bytes()));
    println!("incoming_viewing_key={}", hex(&ivk.to_bytes()));
    println!("address={}", encode_address(network, &ivk.address_at(1u32)));
}
