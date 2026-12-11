use js_sys::Uint8Array;
use wasm_bindgen::prelude::*;

use crate::address::{encode_address, Network, ShieldedAddress, ORCHARD_ADDRESS_SIZE};
use crate::memo::Memo;
use crate::message::MessageBox;
use crate::view::{incoming_viewing_key_from_bytes, CampaignView};
use crate::viewkey::{encode_viewing_key, parse_viewing_key};

fn js_error(error: impl std::fmt::Display) -> JsError {
    JsError::new(&error.to_string())
}

#[wasm_bindgen(js_name = "isShieldedAddress")]
pub fn is_shielded_address(text: &str, testnet: bool) -> bool {
    let expected = if testnet { Network::Testnet } else { Network::Mainnet };
    ShieldedAddress::parse(text).is_ok_and(|address| address.network == expected)
}

#[wasm_bindgen(js_name = "addressToBytes")]
pub fn address_to_bytes(text: &str) -> Result<Uint8Array, JsError> {
    let address = ShieldedAddress::parse(text).map_err(js_error)?;
    Ok(Uint8Array::from(
        address.address.to_raw_address_bytes().as_slice(),
    ))
}

#[wasm_bindgen(js_name = "addressFromBytes")]
pub fn address_from_bytes(raw: &[u8], testnet: bool) -> Result<String, JsError> {
    let raw: &[u8; ORCHARD_ADDRESS_SIZE] = raw
        .try_into()
        .map_err(|_| js_error(crate::Error::InvalidAddress))?;
    let address = Option::from(orchard::Address::from_raw_address_bytes(raw))
        .ok_or_else(|| js_error(crate::Error::InvalidAddress))?;
    let network = if testnet { Network::Testnet } else { Network::Mainnet };
    Ok(encode_address(network, &address))
}

#[wasm_bindgen(js_name = "toIncomingViewingKey")]
pub fn to_incoming_viewing_key(viewing_key: &[u8]) -> Result<Uint8Array, JsError> {
    let ivk = incoming_viewing_key_from_bytes(viewing_key).map_err(js_error)?;
    Ok(Uint8Array::from(ivk.to_bytes().as_slice()))
}

/// The 64-byte incoming viewing key a pasted key stands for. Refuses a key that names the
/// other network.
#[wasm_bindgen(js_name = "parseViewingKey")]
pub fn parse_viewing_key_text(text: &str, testnet: bool) -> Result<Uint8Array, JsError> {
    let (key, network) = parse_viewing_key(text).map_err(js_error)?;
    let expected = if testnet { Network::Testnet } else { Network::Mainnet };
    if network.is_some_and(|network| network != expected) {
        return Err(js_error(crate::Error::ViewingKeyOfOtherNetwork));
    }
    Ok(Uint8Array::from(key.to_bytes().as_slice()))
}

#[wasm_bindgen(js_name = "formatViewingKey")]
pub fn format_viewing_key(viewing_key: &[u8], testnet: bool) -> Result<String, JsError> {
    let key = incoming_viewing_key_from_bytes(viewing_key).map_err(js_error)?;
    let network = if testnet { Network::Testnet } else { Network::Mainnet };
    Ok(encode_viewing_key(network, &key))
}

#[wasm_bindgen(js_name = "addressAt")]
pub fn address_at(viewing_key: &[u8], index: u32, testnet: bool) -> Result<String, JsError> {
    let ivk = incoming_viewing_key_from_bytes(viewing_key).map_err(js_error)?;
    let network = if testnet { Network::Testnet } else { Network::Mainnet };
    Ok(encode_address(network, &ivk.address_at(index)))
}

#[wasm_bindgen]
pub struct Donation {
    credits: u64,
    memo: Memo,
}

#[wasm_bindgen]
impl Donation {
    #[wasm_bindgen(getter)]
    pub fn credits(&self) -> u64 {
        self.credits
    }

    #[wasm_bindgen(getter)]
    pub fn text(&self) -> Option<String> {
        match &self.memo {
            Memo::Text(text) => Some(text.clone()),
            _ => None,
        }
    }

    #[wasm_bindgen(getter)]
    pub fn reference(&self) -> Option<Uint8Array> {
        match &self.memo {
            Memo::Reference(reference) => Some(Uint8Array::from(reference.as_slice())),
            _ => None,
        }
    }
}

#[wasm_bindgen(js_name = "CampaignView")]
pub struct WasmCampaignView(CampaignView);

#[wasm_bindgen(js_class = "CampaignView")]
impl WasmCampaignView {
    #[wasm_bindgen(constructor)]
    pub fn new(viewing_key: &[u8], address: &str) -> Result<WasmCampaignView, JsError> {
        let address = ShieldedAddress::parse(address).map_err(js_error)?;
        CampaignView::new(viewing_key, &address)
            .map(WasmCampaignView)
            .map_err(js_error)
    }

    pub fn open(&self, cmx: &[u8], nullifier: &[u8], encrypted_note: &[u8]) -> Option<Donation> {
        self.0
            .open(cmx, nullifier, encrypted_note)
            .map(|donation| Donation {
                credits: donation.credits,
                memo: donation.memo,
            })
    }
}

#[wasm_bindgen]
pub struct Message {
    commitment: [u8; 32],
    payload: Vec<u8>,
}

#[wasm_bindgen]
impl Message {
    #[wasm_bindgen(getter)]
    pub fn commitment(&self) -> Uint8Array {
        Uint8Array::from(self.commitment.as_slice())
    }

    #[wasm_bindgen(getter)]
    pub fn payload(&self) -> Uint8Array {
        Uint8Array::from(self.payload.as_slice())
    }
}

#[wasm_bindgen(js_name = "MessageBox")]
pub struct WasmMessageBox(MessageBox);

#[wasm_bindgen(js_class = "MessageBox")]
impl WasmMessageBox {
    #[wasm_bindgen(constructor)]
    pub fn new(
        message_key: &[u8],
        contract_id: &[u8],
        document_type_name: &str,
        recipient_identity_id: &[u8],
    ) -> Result<WasmMessageBox, JsError> {
        MessageBox::new(message_key, contract_id, document_type_name, recipient_identity_id)
            .map(WasmMessageBox)
            .map_err(js_error)
    }

    pub fn open(&self, entry: &[u8]) -> Option<Message> {
        self.0.open(entry).map(|message| Message {
            commitment: message.commitment,
            payload: message.payload,
        })
    }
}
