use orchard::keys::{FullViewingKey, IncomingViewingKey, PreparedIncomingViewingKey, Scope};
use orchard::memo::DashMemo;
use orchard::note::{ExtractedNoteCommitment, Nullifier};
use orchard::note_encryption::OrchardDomain;
use orchard::zcash_note_encryption::note_bytes::NoteBytesData;
use orchard::zcash_note_encryption::{try_note_decryption, EphemeralKeyBytes, ShieldedOutput};
use orchard::Address;

use crate::address::ShieldedAddress;
use crate::memo::{Memo, MEMO_SIZE};
use crate::Error;

pub const INCOMING_VIEWING_KEY_SIZE: usize = 64;
pub const FULL_VIEWING_KEY_SIZE: usize = 96;

const COMPACT_NOTE_SIZE: usize = 52;
const ENC_CIPHERTEXT_SIZE: usize = 104;
const EPK_SIZE: usize = 32;
const OUT_CIPHERTEXT_SIZE: usize = 80;
const ENCRYPTED_NOTE_SIZE: usize = EPK_SIZE + ENC_CIPHERTEXT_SIZE + OUT_CIPHERTEXT_SIZE;

pub fn incoming_viewing_key_from_bytes(bytes: &[u8]) -> Result<IncomingViewingKey, Error> {
    match bytes.len() {
        INCOMING_VIEWING_KEY_SIZE => {
            let bytes: &[u8; INCOMING_VIEWING_KEY_SIZE] = bytes.try_into().expect("length checked");
            Option::from(IncomingViewingKey::from_bytes(bytes)).ok_or(Error::InvalidViewingKey)
        }
        FULL_VIEWING_KEY_SIZE => {
            let bytes: &[u8; FULL_VIEWING_KEY_SIZE] = bytes.try_into().expect("length checked");
            FullViewingKey::from_bytes(bytes)
                .map(|fvk| fvk.to_ivk(Scope::External))
                .ok_or(Error::InvalidViewingKey)
        }
        _ => Err(Error::InvalidViewingKey),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Donation {
    pub credits: u64,
    pub memo: Memo,
}

pub struct CampaignView {
    address: Address,
    prepared: PreparedIncomingViewingKey,
}

impl CampaignView {
    pub fn new(viewing_key: &[u8], address: &ShieldedAddress) -> Result<Self, Error> {
        let ivk = incoming_viewing_key_from_bytes(viewing_key)?;
        let index = ivk
            .diversifier_index(&address.address)
            .ok_or(Error::AddressNotOfViewingKey)?;
        if u128::from(index) == 0 {
            return Err(Error::DefaultAddress);
        }
        Ok(Self {
            address: address.address,
            prepared: PreparedIncomingViewingKey::new(&ivk),
        })
    }

    pub fn open(&self, cmx: &[u8], nullifier: &[u8], encrypted_note: &[u8]) -> Option<Donation> {
        let cmx: &[u8; 32] = cmx.try_into().ok()?;
        let cmx = Option::from(ExtractedNoteCommitment::from_bytes(cmx))?;
        let nullifier: &[u8; 32] = nullifier.try_into().ok()?;
        let nullifier = Option::from(Nullifier::from_bytes(nullifier))?;
        if encrypted_note.len() < ENCRYPTED_NOTE_SIZE {
            return None;
        }
        let epk: [u8; EPK_SIZE] = encrypted_note[..EPK_SIZE].try_into().ok()?;
        let enc: [u8; ENC_CIPHERTEXT_SIZE] = encrypted_note
            [EPK_SIZE..EPK_SIZE + ENC_CIPHERTEXT_SIZE]
            .try_into()
            .ok()?;
        let output = Output {
            cmx,
            epk: EphemeralKeyBytes(epk),
            enc: NoteBytesData(enc),
        };
        let domain = OrchardDomain::<DashMemo>::for_nullifier(nullifier);
        let (note, recipient, memo): (_, _, [u8; MEMO_SIZE]) =
            try_note_decryption(&domain, &self.prepared, &output)?;
        let credits = note.value().inner();
        if recipient != self.address || credits == 0 {
            return None;
        }
        Some(Donation {
            credits,
            memo: Memo::from_bytes(&memo),
        })
    }
}

struct Output {
    cmx: ExtractedNoteCommitment,
    epk: EphemeralKeyBytes,
    enc: NoteBytesData<ENC_CIPHERTEXT_SIZE>,
}

impl ShieldedOutput<OrchardDomain<DashMemo>> for Output {
    fn ephemeral_key(&self) -> EphemeralKeyBytes {
        EphemeralKeyBytes(self.epk.0)
    }

    fn cmstar(&self) -> &ExtractedNoteCommitment {
        &self.cmx
    }

    fn enc_ciphertext(&self) -> Option<&NoteBytesData<ENC_CIPHERTEXT_SIZE>> {
        Some(&self.enc)
    }

    fn enc_ciphertext_compact(&self) -> NoteBytesData<COMPACT_NOTE_SIZE> {
        let mut compact = [0u8; COMPACT_NOTE_SIZE];
        compact.copy_from_slice(&self.enc.0[..COMPACT_NOTE_SIZE]);
        NoteBytesData(compact)
    }
}
