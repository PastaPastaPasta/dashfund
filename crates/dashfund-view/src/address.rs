use bech32::{Bech32m, Hrp};
use orchard::Address;

use crate::Error;

pub const ORCHARD_ADDRESS_SIZE: usize = 43;
const ORCHARD_TYPE_BYTE: u8 = 0x10;
const HRP_MAINNET: &str = "dash";
const HRP_TESTNET: &str = "tdash";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Network {
    Mainnet,
    Testnet,
}

impl Network {
    fn hrp(self) -> Hrp {
        Hrp::parse(match self {
            Network::Mainnet => HRP_MAINNET,
            Network::Testnet => HRP_TESTNET,
        })
        .expect("static HRP is valid")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ShieldedAddress {
    pub network: Network,
    pub address: Address,
}

impl ShieldedAddress {
    pub fn parse(text: &str) -> Result<Self, Error> {
        let (hrp, payload) = bech32::decode(text.trim()).map_err(|_| Error::InvalidAddress)?;
        if bech32::encode::<Bech32m>(hrp, &payload).ok().as_deref()
            != Some(text.trim().to_ascii_lowercase().as_str())
        {
            return Err(Error::InvalidAddress);
        }
        let network = match hrp.to_lowercase().as_str() {
            HRP_MAINNET => Network::Mainnet,
            HRP_TESTNET => Network::Testnet,
            _ => return Err(Error::InvalidAddress),
        };
        let (type_byte, raw) = payload.split_first().ok_or(Error::InvalidAddress)?;
        if *type_byte != ORCHARD_TYPE_BYTE {
            return Err(Error::NotShieldedAddress);
        }
        let raw: [u8; ORCHARD_ADDRESS_SIZE] = raw.try_into().map_err(|_| Error::InvalidAddress)?;
        let address = Option::from(Address::from_raw_address_bytes(&raw))
            .ok_or(Error::InvalidAddress)?;
        Ok(Self { network, address })
    }

    pub fn encode(&self) -> String {
        encode_address(self.network, &self.address)
    }
}

pub fn encode_address(network: Network, address: &Address) -> String {
    let mut payload = Vec::with_capacity(1 + ORCHARD_ADDRESS_SIZE);
    payload.push(ORCHARD_TYPE_BYTE);
    payload.extend_from_slice(&address.to_raw_address_bytes());
    bech32::encode::<Bech32m>(network.hrp(), &payload).expect("payload fits bech32m")
}
