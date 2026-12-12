#[allow(lint(self_transfer))]
/// Suish × Lofi Run milestone badges.
/// Badges are soulbound: `Badge` has `key` but not `store`, so once minted it can't be
/// transferred or sold. Each address can claim each badge kind once.
module suish_badges::badges;

use std::string::String;
use sui::display_registry::{Self, DisplayRegistry};
use sui::event;
use sui::package;
use sui::table::{Self, Table};

const EUnknownKind: u64 = 1;
const EAlreadyClaimed: u64 = 2;

const KINDS: u8 = 5;

public struct BADGES has drop {}

public struct Badge has key {
    id: UID,
    kind: u8,
    name: String,
    description: String,
    image_url: String,
    /// The score the player reported when claiming.
    score: u64,
}

/// Held by the publisher; needed once to set up how wallets display badges.
public struct AdminCap has key, store { id: UID }

public struct Registry has key {
    id: UID,
    /// Bitmask of badge kinds claimed per address.
    claimed: Table<address, u64>,
    total_minted: u64,
}

public struct BadgeClaimed has copy, drop {
    owner: address,
    kind: u8,
    score: u64,
}

fun init(otw: BADGES, ctx: &mut TxContext) {
    let publisher = package::claim(otw, ctx);
    transfer::public_transfer(publisher, ctx.sender());
    transfer::transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
    transfer::share_object(Registry { id: object::new(ctx), claimed: table::new(ctx), total_minted: 0 });
}

/// One-time: register how wallets and explorers show a Badge (Display V2).
/// `registry` is the system DisplayRegistry shared at 0xd.
public fun setup_display(_: &AdminCap, registry: &mut DisplayRegistry, ctx: &mut TxContext) {
    let (mut d, cap) = display_registry::new<Badge>(registry, internal::permit<Badge>(), ctx);
    d.set(&cap, b"name".to_string(), b"{name}".to_string());
    d.set(&cap, b"description".to_string(), b"{description}".to_string());
    d.set(&cap, b"image_url".to_string(), b"{image_url}".to_string());
    d.set(&cap, b"project_url".to_string(), b"https://suish.vercel.app".to_string());
    d.set(&cap, b"creator".to_string(), b"Suish".to_string());
    d.share();
    transfer::public_transfer(cap, ctx.sender());
}

/// Claim badge `kind` (0..KINDS) for the sender. Aborts if already claimed.
public fun claim(reg: &mut Registry, kind: u8, score: u64, ctx: &mut TxContext) {
    assert!(kind < KINDS, EUnknownKind);
    let owner = ctx.sender();
    let bit = 1u64 << kind;
    if (!reg.claimed.contains(owner)) reg.claimed.add(owner, 0);
    let mask = reg.claimed.borrow_mut(owner);
    assert!(*mask & bit == 0, EAlreadyClaimed);
    *mask = *mask | bit;
    reg.total_minted = reg.total_minted + 1;

    let (name, description) = info(kind);
    let mut image_url = b"https://suish.vercel.app/badges/".to_string();
    image_url.append(kind_slug(kind));
    image_url.append(b".svg".to_string());

    event::emit(BadgeClaimed { owner, kind, score });
    transfer::transfer(Badge { id: object::new(ctx), kind, name, description, image_url, score }, owner);
}

public fun has_claimed(reg: &Registry, owner: address, kind: u8): bool {
    reg.claimed.contains(owner) && (*reg.claimed.borrow(owner) & (1u64 << kind)) != 0
}

public fun total_minted(reg: &Registry): u64 { reg.total_minted }

public fun kind(b: &Badge): u8 { b.kind }

fun kind_slug(kind: u8): String {
    if (kind == 0) b"first-run".to_string()
    else if (kind == 1) b"score-500".to_string()
    else if (kind == 2) b"score-1500".to_string()
    else if (kind == 3) b"score-3000".to_string()
    else b"snow-collector".to_string()
}

fun info(kind: u8): (String, String) {
    if (kind == 0) (b"First Run".to_string(), b"Finished a first run in Lofi Run on Suish.".to_string())
    else if (kind == 1) (b"Slope Rider".to_string(), b"Scored 500+ in Lofi Run.".to_string())
    else if (kind == 2) (b"Avalanche".to_string(), b"Scored 1,500+ in Lofi Run.".to_string())
    else if (kind == 3) (b"Yeti Legend".to_string(), b"Scored 3,000+ in Lofi Run.".to_string())
    else (b"Snow Collector".to_string(), b"Collected 100 snowflakes in Lofi Run.".to_string())
}

#[test_only]
use sui::test_scenario;

#[test]
fun claim_once_per_kind() {
    let mut s = test_scenario::begin(@0xA);
    init(BADGES {}, s.ctx());
    s.next_tx(@0xB);
    let mut reg = s.take_shared<Registry>();
    claim(&mut reg, 1, 640, s.ctx());
    assert!(has_claimed(&reg, @0xB, 1));
    assert!(!has_claimed(&reg, @0xB, 2));
    assert!(total_minted(&reg) == 1);
    test_scenario::return_shared(reg);
    s.next_tx(@0xB);
    let b = s.take_from_sender<Badge>();
    assert!(kind(&b) == 1);
    s.return_to_sender(b);
    s.end();
}

#[test, expected_failure(abort_code = EAlreadyClaimed)]
fun no_double_claim() {
    let mut s = test_scenario::begin(@0xA);
    init(BADGES {}, s.ctx());
    s.next_tx(@0xB);
    let mut reg = s.take_shared<Registry>();
    claim(&mut reg, 0, 10, s.ctx());
    claim(&mut reg, 0, 10, s.ctx());
    test_scenario::return_shared(reg);
    s.end();
}
