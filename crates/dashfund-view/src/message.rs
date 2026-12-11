use platform_encryption::{
    seal_private_document_entry, PrivateDocumentEnvelopeError, PrivateDocumentRecipient,
    PrivateDocumentRecipientKeys, PrivateDocumentSender, PrivateDocumentTarget,
    PRIVATE_DOCUMENT_ENVELOPE_OVERHEAD_LEN,
};
use secp256k1::{PublicKey, SecretKey};

use crate::Error;

pub const ENTRY_COMMITMENT_SIZE: usize = 32;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DonationMessage {
    pub commitment: [u8; ENTRY_COMMITMENT_SIZE],
    pub payload: Vec<u8>,
}

pub struct MessageBox {
    keys: PrivateDocumentRecipientKeys,
    public_key: PublicKey,
    contract_id: [u8; 32],
    document_type_name: String,
    recipient_identity_id: [u8; 32],
}

impl MessageBox {
    pub fn new(
        message_key: &[u8],
        contract_id: &[u8],
        document_type_name: &str,
        recipient_identity_id: &[u8],
    ) -> Result<Self, Error> {
        let secret_key =
            SecretKey::from_secret_bytes(message_key.try_into().map_err(|_| Error::InvalidMessageKey)?)
                .map_err(|_| Error::InvalidMessageKey)?;
        Ok(Self {
            keys: PrivateDocumentRecipientKeys::new(&[secret_key]),
            public_key: PublicKey::from_secret_key(&secret_key),
            contract_id: contract_id.try_into().map_err(|_| Error::InvalidIdentifier)?,
            document_type_name: document_type_name.to_string(),
            recipient_identity_id: recipient_identity_id
                .try_into()
                .map_err(|_| Error::InvalidIdentifier)?,
        })
    }

    fn target(&self) -> PrivateDocumentTarget<'_> {
        PrivateDocumentTarget {
            contract_id: self.contract_id,
            document_type_name: &self.document_type_name,
        }
    }

    pub fn open(&self, entry: &[u8]) -> Option<DonationMessage> {
        let opened = self
            .keys
            .open(entry, &self.target(), &self.recipient_identity_id)
            .ok()??;
        Some(DonationMessage {
            commitment: *opened.commitment(),
            payload: opened.into_payload(),
        })
    }

    pub fn seal_anonymous(
        &self,
        entry_size: usize,
        payload: &[u8],
        outgoing_viewing_key: &[u8; 32],
        seed: &[u8; 32],
    ) -> Result<Vec<u8>, PrivateDocumentEnvelopeError> {
        seal_private_document_entry(
            &self.target(),
            entry_size,
            &PrivateDocumentRecipient {
                identity_id: self.recipient_identity_id,
                public_key: &self.public_key,
            },
            &PrivateDocumentSender::Anonymous,
            payload,
            outgoing_viewing_key,
            seed,
        )
    }
}

pub fn max_payload_size(entry_size: usize) -> usize {
    entry_size.saturating_sub(PRIVATE_DOCUMENT_ENVELOPE_OVERHEAD_LEN)
}

pub fn entry_commitment(entry: &[u8]) -> Option<[u8; ENTRY_COMMITMENT_SIZE]> {
    entry.get(..ENTRY_COMMITMENT_SIZE)?.try_into().ok()
}
