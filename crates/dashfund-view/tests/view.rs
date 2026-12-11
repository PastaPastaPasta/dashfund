use dashfund_view::address::{encode_address, Network, ShieldedAddress};
use dashfund_view::memo::{Memo, MEMO_SIZE};
use dashfund_view::message::{entry_commitment, max_payload_size, MessageBox};
use dashfund_view::view::CampaignView;
use dashfund_view::viewkey::{encode_viewing_key, parse_viewing_key};
use dashfund_view::Error;
use orchard::keys::{FullViewingKey, Scope, SpendingKey};
use orchard::memo::DashMemo;
use orchard::note::{ExtractedNoteCommitment, RandomSeed, Rho};
use orchard::note_encryption::{OrchardDomain, OrchardNoteEncryption};
use orchard::value::NoteValue;
use orchard::zcash_note_encryption::Domain;
use orchard::{Address, Note};

struct Encrypted {
    cmx: [u8; 32],
    nullifier: [u8; 32],
    encrypted_note: Vec<u8>,
}

fn fvk(seed: u8) -> FullViewingKey {
    FullViewingKey::from(&SpendingKey::from_bytes([seed; 32]).unwrap())
}

fn encrypt(recipient: Address, credits: u64, memo: &Memo, salt: u8) -> Encrypted {
    let mut rho_bytes = [0u8; 32];
    rho_bytes[0] = salt;
    let rho = Rho::from_bytes(&rho_bytes).unwrap();
    let note = (0u8..=255)
        .find_map(|i| {
            let rseed = Option::from(RandomSeed::from_bytes([i ^ salt; 32], &rho))?;
            Option::<Note>::from(Note::from_parts(
                recipient,
                NoteValue::from_raw(credits),
                rho,
                rseed,
            ))
        })
        .unwrap();
    let cmx = ExtractedNoteCommitment::from(note.commitment());
    let memo_bytes: [u8; MEMO_SIZE] = memo.to_bytes();
    let encryption = OrchardNoteEncryption::<DashMemo>::new(None, note, memo_bytes);
    let epk = OrchardDomain::<DashMemo>::epk_bytes(encryption.epk());
    let mut encrypted_note = Vec::new();
    encrypted_note.extend_from_slice(&epk.0);
    encrypted_note.extend_from_slice(encryption.encrypt_note_plaintext().as_ref());
    encrypted_note.extend_from_slice(&[0u8; 80]);
    Encrypted {
        cmx: cmx.to_bytes(),
        nullifier: rho_bytes,
        encrypted_note,
    }
}

fn campaign(seed: u8, index: u32) -> (FullViewingKey, ShieldedAddress) {
    let fvk = fvk(seed);
    let address = ShieldedAddress {
        network: Network::Testnet,
        address: fvk.address_at(index, Scope::External),
    };
    (fvk, address)
}

#[test]
fn a_donation_to_the_campaign_address_opens_with_its_amount_and_memo() {
    let (fvk, address) = campaign(7, 5);
    let ivk = fvk.to_ivk(Scope::External).to_bytes();
    let view = CampaignView::new(&ivk, &address).unwrap();

    let text = encrypt(address.address, 150_000_000_000, &Memo::Text("Good luck!".into()), 1);
    let donation = view
        .open(&text.cmx, &text.nullifier, &text.encrypted_note)
        .unwrap();
    assert_eq!(donation.credits, 150_000_000_000);
    assert_eq!(donation.memo, Memo::Text("Good luck!".into()));

    let reference = encrypt(address.address, 1, &Memo::Reference([9; 32]), 2);
    let donation = view
        .open(&reference.cmx, &reference.nullifier, &reference.encrypted_note)
        .unwrap();
    assert_eq!(donation.memo, Memo::Reference([9; 32]));

    let nothing = encrypt(address.address, 0, &Memo::Text("spam".into()), 4);
    assert!(view.open(&nothing.cmx, &nothing.nullifier, &nothing.encrypted_note).is_none());

    let empty = encrypt(address.address, 42, &Memo::Empty, 3);
    let donation = view
        .open(&empty.cmx, &empty.nullifier, &empty.encrypted_note)
        .unwrap();
    assert_eq!(donation, dashfund_view::view::Donation { credits: 42, memo: Memo::Empty });
}

#[test]
fn a_full_viewing_key_is_reduced_to_the_same_view() {
    let (fvk, address) = campaign(7, 5);
    let view = CampaignView::new(&fvk.to_bytes(), &address).unwrap();
    let note = encrypt(address.address, 10, &Memo::Empty, 1);
    assert!(view.open(&note.cmx, &note.nullifier, &note.encrypted_note).is_some());
}

#[test]
fn notes_to_other_addresses_of_the_account_are_not_donations() {
    let (fvk, address) = campaign(7, 5);
    let view = CampaignView::new(&fvk.to_ivk(Scope::External).to_bytes(), &address).unwrap();

    let change = encrypt(fvk.address_at(0u32, Scope::External), 10, &Memo::Empty, 1);
    assert!(view.open(&change.cmx, &change.nullifier, &change.encrypted_note).is_none());

    let sibling = encrypt(fvk.address_at(6u32, Scope::External), 10, &Memo::Empty, 2);
    assert!(view.open(&sibling.cmx, &sibling.nullifier, &sibling.encrypted_note).is_none());
}

#[test]
fn notes_of_another_wallet_and_malformed_notes_do_not_open() {
    let (fvk, address) = campaign(7, 5);
    let view = CampaignView::new(&fvk.to_ivk(Scope::External).to_bytes(), &address).unwrap();

    let (_, other) = campaign(8, 5);
    let note = encrypt(other.address, 10, &Memo::Empty, 1);
    assert!(view.open(&note.cmx, &note.nullifier, &note.encrypted_note).is_none());

    let mine = encrypt(address.address, 10, &Memo::Empty, 2);
    assert!(view.open(&mine.cmx, &mine.nullifier, &mine.encrypted_note[..215]).is_none());
    assert!(view.open(&mine.cmx[..31], &mine.nullifier, &mine.encrypted_note).is_none());
    let mut tampered = mine.encrypted_note.clone();
    tampered[40] ^= 1;
    assert!(view.open(&mine.cmx, &mine.nullifier, &tampered).is_none());
}

#[test]
fn a_campaign_refuses_a_foreign_or_default_address_and_a_bad_key() {
    let (fvk, address) = campaign(7, 5);
    let ivk = fvk.to_ivk(Scope::External).to_bytes();

    let (_, foreign) = campaign(8, 5);
    assert_eq!(CampaignView::new(&ivk, &foreign).err(), Some(Error::AddressNotOfViewingKey));

    let (_, default) = campaign(7, 0);
    assert_eq!(CampaignView::new(&ivk, &default).err(), Some(Error::DefaultAddress));

    assert_eq!(CampaignView::new(&ivk[..63], &address).err(), Some(Error::InvalidViewingKey));
    assert_eq!(CampaignView::new(&[0xff; 64], &address).err(), Some(Error::InvalidViewingKey));
}

#[test]
fn addresses_round_trip_and_reject_other_kinds() {
    let (_, address) = campaign(7, 5);
    let text = address.encode();
    assert!(text.starts_with("tdash1z"));
    assert_eq!(ShieldedAddress::parse(&text).unwrap(), address);
    assert_eq!(ShieldedAddress::parse(&text.to_uppercase()).unwrap(), address);
    assert_eq!(ShieldedAddress::parse(&format!(" {text}")).err(), Some(Error::InvalidAddress));
    assert_eq!(ShieldedAddress::parse(&format!("{text}\n")).err(), Some(Error::InvalidAddress));

    let mainnet = encode_address(Network::Mainnet, &address.address);
    assert!(mainnet.starts_with("dash1z"));
    assert_eq!(ShieldedAddress::parse(&mainnet).unwrap().network, Network::Mainnet);

    let mut broken = text.clone();
    broken.pop();
    broken.push(if text.ends_with('q') { 'p' } else { 'q' });
    assert_eq!(ShieldedAddress::parse(&broken).err(), Some(Error::InvalidAddress));

    let hrp = bech32::Hrp::parse("tdash").unwrap();
    let mut transparent = vec![0xb0u8];
    transparent.extend_from_slice(&[1u8; 20]);
    let transparent = bech32::encode::<bech32::Bech32m>(hrp, &transparent).unwrap();
    assert_eq!(ShieldedAddress::parse(&transparent).err(), Some(Error::NotShieldedAddress));

    let mut legacy = vec![0x10u8];
    legacy.extend_from_slice(&address.address.to_raw_address_bytes());
    let legacy = bech32::encode::<bech32::Bech32>(hrp, &legacy).unwrap();
    assert_eq!(ShieldedAddress::parse(&legacy).err(), Some(Error::InvalidAddress));
}

#[test]
fn memos_round_trip() {
    for memo in [
        Memo::Empty,
        Memo::Text("x".repeat(32)),
        Memo::Text("héllo".into()),
        Memo::Reference([3; 32]),
        Memo::Other { kind: 77, payload: [1; 32] },
    ] {
        assert_eq!(Memo::from_bytes(&memo.to_bytes()), memo);
    }
    let mut invalid_text = [0u8; MEMO_SIZE];
    invalid_text[0] = 1;
    invalid_text[4] = 0xff;
    assert!(matches!(Memo::from_bytes(&invalid_text), Memo::Other { kind: 1, .. }));
}

#[test]
fn a_memo_written_as_plain_text_across_all_36_bytes_reads_as_text() {
    let mut raw = [0u8; MEMO_SIZE];
    raw[..10].copy_from_slice(b"Good luck!");
    assert_eq!(Memo::from_bytes(&raw), Memo::Text("Good luck!".into()));

    let full = [b'x'; MEMO_SIZE];
    assert_eq!(Memo::from_bytes(&full), Memo::Text("x".repeat(36)));

    let mut control = [0u8; MEMO_SIZE];
    control[..6].copy_from_slice(b"hi\x07yo!");
    assert!(matches!(Memo::from_bytes(&control), Memo::Other { .. }));

    let mut binary = [0u8; MEMO_SIZE];
    binary[..4].copy_from_slice(&[0xde, 0xad, 0xbe, 0xef]);
    assert!(matches!(Memo::from_bytes(&binary), Memo::Other { .. }));
}

#[test]
fn viewing_keys_round_trip_as_text_and_reject_what_is_not_one() {
    let (fvk, _) = campaign(7, 5);
    let ivk = fvk.to_ivk(Scope::External);
    let text = encode_viewing_key(Network::Testnet, &ivk);
    assert!(text.starts_with("tdashivk1"));
    let (parsed, network) = parse_viewing_key(&format!("  {text}\n")).unwrap();
    assert_eq!(parsed.to_bytes(), ivk.to_bytes());
    assert_eq!(network, Some(Network::Testnet));
    assert!(encode_viewing_key(Network::Mainnet, &ivk).starts_with("dashivk1"));

    let hex: String = ivk.to_bytes().iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(parse_viewing_key(&hex).unwrap().0.to_bytes(), ivk.to_bytes());
    let full: String = fvk.to_bytes().iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(parse_viewing_key(&full).unwrap().0.to_bytes(), ivk.to_bytes());

    let mut broken = text.clone();
    broken.pop();
    broken.push(if text.ends_with('q') { 'p' } else { 'q' });
    assert_eq!(parse_viewing_key(&broken).err(), Some(Error::InvalidViewingKey));
    assert_eq!(parse_viewing_key("not a key").err(), Some(Error::InvalidViewingKey));
    assert_eq!(parse_viewing_key(&hex[..126]).err(), Some(Error::InvalidViewingKey));
    let (_, address) = campaign(7, 5);
    assert_eq!(parse_viewing_key(&address.encode()).err(), Some(Error::InvalidViewingKey));
}

#[test]
fn a_message_opens_only_for_its_campaign() {
    let contract = [1u8; 32];
    let organizer = [2u8; 32];
    let messages = MessageBox::new(&[5u8; 32], &contract, "donationNote", &organizer).unwrap();
    let payload = b"Thank you for doing this, from all of us.".to_vec();
    let entry = messages
        .seal_anonymous(1024, &payload, &[6u8; 32], &[7u8; 32])
        .unwrap();
    assert_eq!(entry.len(), 1024);
    assert_eq!(max_payload_size(1024), 725);

    let opened = messages.open(&entry).unwrap();
    assert_eq!(opened.payload, payload);
    assert_eq!(Some(opened.commitment), entry_commitment(&entry));

    let other_key = MessageBox::new(&[8u8; 32], &contract, "donationNote", &organizer).unwrap();
    assert!(other_key.open(&entry).is_none());
    let other_type = MessageBox::new(&[5u8; 32], &contract, "other", &organizer).unwrap();
    assert!(other_type.open(&entry).is_none());
    let other_identity = MessageBox::new(&[5u8; 32], &contract, "donationNote", &[3u8; 32]).unwrap();
    assert!(other_identity.open(&entry).is_none());
    assert!(messages.open(&entry[..1000]).is_none());

    assert_eq!(
        MessageBox::new(&[0u8; 32], &contract, "donationNote", &organizer).err(),
        Some(Error::InvalidMessageKey)
    );
}
