/**
 * ui/watch-view.js — the Watchlist on Deck as a list beside one entry (0.23.0). Worked out from foundry/watch.js, no game calls:
 * what is for a job, what turned up, what he watches for himself, and what the crew is looking for.
 */
const list = (l) => (l.length < 2 ? l[0] ?? '' : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);

/**
 * `all`: the watches of one character. `h`: { sel, open, eb, first(id), name(id), crew: [{ id, name }], fixer, client(orderId), since(time) }.
 * Shared entries show who is looking and nothing else: whether it is for a job is not known here, because it is not in what was shared.
 */
export function watchDeck(all, h) {
  const whom = (to) => (to === 'crew' || (h.crew.length > 1 && h.crew.every((c) => to.includes(c.id))) ? 'the whole crew' : list(to.map(h.first)));
  const row = (w) => { const hit = !w.of && !!w.hit, sure = w.fresh.some((x) => x.sure), new1 = !!w.of && !!w.hit;
    return { id: w.id, img: w.item.img, name: w.item.name, price: w.price === null ? '' : h.eb(w.price), tone: hit ? 'yellow' : w.of ? 'cyan' : 'amber', hit, turn: hit ? (w.order ? 'A way opened' : sure ? 'One turned up' : 'A possible match') : new1 ? 'There is one where you look' : w.gone ? 'Not sold here any more' : 'Watching',
      sub: w.of ? `${h.first(w.by)} is looking for one` : `${w.order ? `For ${h.client(w.order)}${w.want > 1 ? ` · ${w.need} of ${w.want} to find` : ''}` : 'For yourself'}${w.to.length ? ` · shared with ${whom(w.to)}` : ''}` }; };
  const src = [['For your jobs', 'cyan', all.filter((w) => w.order)], ['Turned up', 'yellow', all.filter((w) => !w.order && !w.of && w.hit)], ['For yourself', 'amber', all.filter((w) => !w.order && !w.of && !w.hit)], ['Your crew is looking for', 'cyan', all.filter((w) => w.of)]];
  const groups = src.map(([label, tone, l]) => ({ label, tone, rows: l.map(row).sort((a, b) => b.hit - a.hit || a.name.localeCompare(b.name)) })).filter((g) => g.rows.length), rows = groups.flatMap((g) => g.rows);
  // What is in view stays in view, also when it moves to another part of the list. When it is gone, nothing is picked.
  const lost = !!h.sel && !rows.some((r) => r.id === h.sel), sel = lost ? null : h.sel ?? rows[0]?.id ?? null; for (const r of rows) r.sel = r.id === sel;
  const w = all.find((x) => x.id === sel) ?? null, r = rows.find((x) => x.sel) ?? null;
  let one = null;
  if (w) {
    const places = [...new Map([...w.fresh, ...w.there].flatMap((o) => o.at).map((a) => [a.id, a])).values()], shelf = w.fresh.some((o) => o.kind === 'shelf') || (!w.fresh.length && w.there.some((o) => o.kind === 'shelf'));
    const go = [...(w.order ? [{ to: 'job', text: 'Go to the job' }] : []), ...(!w.order ? places.map((a) => ({ to: a.id, text: a.id === w.actorId ? 'Open your sheet' : `Open ${a.name}` })) : []), ...(!w.order && shelf ? [{ to: 'shop', text: 'See it in the Shop' }] : [])];
    const before = w.there.map((x) => x.where).join(', ');
    one = { ...r, item: w.item, uuid: w.item.uuid, mine: !w.of, job: !!w.order, label: w.of ? 'Your crew is looking for this' : w.order ? `For ${h.client(w.order)} · ${w.want > 1 ? `${w.need} of ${w.want} still to find` : 'on a job'}` : w.since ? `Watching since ${h.since(w.since)}` : 'On your Watchlist',
      state: r.hit ? r.turn : w.of ? `${h.first(w.by)} is looking for one` : 'Watching',
      note: w.gone ? 'This is not sold here any more, so nothing can turn up.' : w.hit ? w.hit : w.of ? (before ? `You could help: there is one ${before}.` : 'Nothing where you look.') : before ? `Nothing new. You know about: ${before}.` : 'Nothing yet.',
      more: w.of ? `Only you see this. ${h.first(w.by)} is not told what you have: that is up to you.` : null, main: r.hit ? go[0] ?? null : null, go: r.hit ? go.slice(1) : go, keep: r.hit, got: r.hit && !w.order,
      share: w.of ? null : { any: h.crew.length > 0, ticks: h.crew.map((c) => ({ id: c.id, name: c.name, on: w.to === 'crew' || w.to.includes(c.id) })), all: h.crew.length > 1 ? { on: w.to === 'crew' } : null,
        note: !h.crew.length ? 'You are in no crew yet, so there is nobody to tell.' : `${w.to.length ? `${whom(w.to)[0].toUpperCase()}${whom(w.to).slice(1)} ${w.to === 'crew' || w.to.length === 1 || whom(w.to) === 'the whole crew' ? 'sees' : 'see'} it.` : 'Only you, until you tick somebody.'} They read the item and your name${w.order ? ', not the job, the client or your contacts' : ''}.` },
      where: h.fixer ? 'Your own gear, the stashes and vehicles you can use, and the shelves of the people you know.' : 'Your own gear, and the stashes and vehicles you can use.' };
  }
  return { sel, open: h.open && !!one, groups, one, empty: 'Nothing yet. Pick something in the Shop and choose “Keep an eye out”. It is free.', pick: lost ? 'That entry is no longer here. Pick one on the left.' : 'Pick something on the left.' };
}
