use std::collections::HashMap;
use std::process::ExitCode;

use dpp::address_funds::OrchardAddress;
use dpp::balances::credits::CREDITS_PER_DUFF;
use dpp::identity::state_transition::asset_lock_proof::chain::ChainAssetLockProof;
use dpp::prelude::AssetLockProof;
use dpp::serialization::PlatformSerializable;
use dpp::shielded::builder::{build_shield_from_asset_lock_transition, OrchardProver};
use dpp::shielded::compute_minimum_shielded_fee;
use dpp::shielded::memo::ShieldedMemo;
use dpp::version::PlatformVersion;
use grovedb_commitment_tree::ProvingKey;

const USAGE: &str = "usage: dashfund-donate --address <dash1z…> --lock-txid <hex> --lock-height <n> \
--lock-duffs <n> --protocol <n> [--text <memo> | --reference <64 hex>]\n\
The asset lock's private key (64 hex) is read from the DASHFUND_LOCK_KEY environment variable.\n\
Prints the state transition, in hex, that pays the whole asset lock less the fee to the address.";

struct Prover(ProvingKey);

impl OrchardProver for Prover {
    fn proving_key(&self) -> &ProvingKey {
        &self.0
    }
}

fn arguments() -> Result<HashMap<String, String>, String> {
    let mut values = HashMap::new();
    let mut args = std::env::args().skip(1);
    while let Some(flag) = args.next() {
        let name = flag
            .strip_prefix("--")
            .ok_or_else(|| format!("unexpected argument {flag}"))?;
        let value = args.next().ok_or_else(|| format!("--{name} needs a value"))?;
        values.insert(name.to_string(), value);
    }
    Ok(values)
}

fn run() -> Result<String, String> {
    let args = arguments()?;
    let required = |name: &str| {
        args.get(name)
            .cloned()
            .ok_or_else(|| format!("--{name} is required\n{USAGE}"))
    };

    let recipient = OrchardAddress::from_bech32m_string(&required("address")?)
        .map_err(|error| format!("invalid address: {error}"))?;
    let protocol: u32 = required("protocol")?
        .parse()
        .map_err(|_| "invalid --protocol".to_string())?;
    let platform_version =
        PlatformVersion::get(protocol).map_err(|error| format!("unknown protocol: {error}"))?;
    let height: u32 = required("lock-height")?
        .parse()
        .map_err(|_| "invalid --lock-height".to_string())?;
    let duffs: u64 = required("lock-duffs")?
        .parse()
        .map_err(|_| "invalid --lock-duffs".to_string())?;

    let mut txid: [u8; 32] = hex::decode(required("lock-txid")?)
        .ok()
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or("invalid --lock-txid")?;
    txid.reverse();
    let mut out_point = [0u8; 36];
    out_point[..32].copy_from_slice(&txid);

    let key: [u8; 32] = std::env::var("DASHFUND_LOCK_KEY")
        .ok()
        .and_then(|text| hex::decode(text.trim()).ok())
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or("DASHFUND_LOCK_KEY must hold the asset lock's 64 hex private key")?;

    let memo = match (args.get("text"), args.get("reference")) {
        (Some(_), Some(_)) => return Err("--text and --reference are alternatives".into()),
        (Some(text), None) => ShieldedMemo::text(text.clone()),
        (None, Some(reference)) => ShieldedMemo::payment_ref(
            &hex::decode(reference).map_err(|_| "invalid --reference".to_string())?,
        ),
        (None, None) => Ok(ShieldedMemo::Empty),
    }
    .map_err(|error| error.to_string())?;

    let base_cost = platform_version
        .dpp
        .state_transitions
        .identities
        .asset_locks
        .required_asset_lock_duff_balance_for_processing_start_for_address_funding
        * CREDITS_PER_DUFF;
    let fee = compute_minimum_shielded_fee(2, platform_version).map_err(|e| e.to_string())? + base_cost;
    let credits = duffs
        .checked_mul(CREDITS_PER_DUFF)
        .and_then(|value| value.checked_sub(fee))
        .filter(|amount| *amount > 0)
        .ok_or_else(|| format!("the asset lock does not cover the {fee} credit fee"))?;

    eprintln!("building the proving key");
    let prover = Prover(ProvingKey::build());
    eprintln!("proving a donation of {credits} credits (fee {fee})");
    let transition = build_shield_from_asset_lock_transition(
        &recipient,
        credits,
        AssetLockProof::Chain(ChainAssetLockProof::new(height, out_point)),
        &key,
        &prover,
        memo.to_bytes(),
        None,
        None,
        0,
        platform_version,
    )
    .map_err(|error| error.to_string())?;
    let bytes = transition.serialize_to_bytes().map_err(|e| e.to_string())?;
    Ok(hex::encode(bytes))
}

fn main() -> ExitCode {
    match run() {
        Ok(transition) => {
            println!("{transition}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
