pub mod address;
pub mod memo;
pub mod message;
pub mod view;
pub mod viewkey;

#[cfg(target_arch = "wasm32")]
mod wasm;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum Error {
    #[error("not a valid Dash Platform address")]
    InvalidAddress,
    #[error("not a shielded address: a shielded address starts with dash1z or tdash1z")]
    NotShieldedAddress,
    #[error("not a valid viewing key: expected a 64-byte incoming or 96-byte full viewing key")]
    InvalidViewingKey,
    #[error("the viewing key is for the other network")]
    ViewingKeyOfOtherNetwork,
    #[error("the address does not belong to the viewing key")]
    AddressNotOfViewingKey,
    #[error("the address is the account's default address, which also receives the account's own change; use a fresh address")]
    DefaultAddress,
    #[error("not a valid message key: expected a 32-byte secp256k1 secret key")]
    InvalidMessageKey,
    #[error("not a valid 32-byte identifier")]
    InvalidIdentifier,
}
