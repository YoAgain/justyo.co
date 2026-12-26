// What a YoPhone (YoPhone.astro beside this file) does, after the iOS app (FriendList.swift, SwipeActions.swift):
//
// - One-tap Yos ("Sent Yo!", "Sent 2× Yo!"), staggered friend & group replies, moving to top.
// - Horizontal bar swipes (SwipeActions.swift):
//   - Right-to-left (←): opens Block (grey, friends only) & Trash (Alizarin red; Leave on groups). Tapping an open bar
//     closes it; tapping Trash/Leave/Block removes the bar.
//   - Left-to-right (→): peeks last activity ("Sent Yo · 2m ago") on Amethyst and springs back on release.
// - "+" inline username field (canonical characters, 4 to 16).
// - "Yo" menu (bottom left): Invite ("Your Code" QR sheet), Add Group sheet, Settings.
// - Camera mode (bottom right): quick tap snaps a photo ("Sending 📷" + cancelable 2-second undo ring → "Sent 📷");
//   holding a bar records video ("● 0:01 …") while sliding that same finger up/down zooms smoothly; library picker.
// - playDemo(topicId): drives this real YoPhone + its floating tutorial hand for /p/how-to; stops at once when the
//   visitor interacts with the phone directly.

import { heard, playClick, playShutter, playYo } from '../../lib/yo-sound';

const SENT_SECONDS = 1.5;
const YO_SOLID_SECONDS = 3;
const YO_SECONDS = 5;
const REPLY_SECONDS = [1.2, 3];
const REPLY_GAP_SECONDS = 0.6;
const BURST_GAP_SECONDS = 0.8;
const ROWS = ['#1ABC9C', '#2ECC71', '#3498DB', '#34495E', '#16A085', '#F1C40F', '#2980B9', '#8E44AD'];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const ease = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

const yoWords = (count: number) => (count <= 1 ? 'Yo' : `${count}× Yo`);
const sentWords = (count: number) => (count <= 1 ? 'Sent Yo!' : `Sent ${count}× Yo!`);

// ---- Usernames ----

const graphemes = (s: string) =>
  'Segmenter' in Intl ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((g) => g.segment) : [...s];
const isLetter = (g: string) => /^\p{Script=Latin}\p{M}*$/u.test(g);
const isEmoji = (g: string) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g);
const isOther = (g: string) => /^[0-9_]$/.test(g);

function canonical(typed: string) {
  const kept: string[] = [];
  for (const g of graphemes(typed.normalize('NFC'))) {
    if (kept.length >= 16) break;
    if (isLetter(g) || isEmoji(g) || (kept.length > 0 && isOther(g))) kept.push(g);
  }
  return kept.join('');
}

const skeleton = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/0/g, 'O').replace(/[1L]/g, 'I');

// ---- Bar text layout ----

type Sender = { name: string; count: number };
type Words =
  | { kind: 'title'; text: string }
  | { kind: 'arrival'; count: number; name: string }
  | { kind: 'senders'; senders: Sender[] };

const SMALL = 24 / 36;
const MARGIN = 20 / 390;
const SLACK = 16 / 390;

let measurer: CanvasRenderingContext2D | null | undefined;
function widthOf(text: string, px: number) {
  if (measurer === undefined) measurer = document.createElement('canvas').getContext('2d');
  const spacing = graphemes(text).length * px * 0.01;
  if (!measurer) return text.length * px * 0.7 + spacing;
  measurer.font = `700 ${px}px Montserrat, sans-serif`;
  return measurer.measureText(text).width + spacing;
}

function flowTwoLines(senders: Sender[], w: (text: string) => number, room: number): [string, string] {
  const prefix = `${yoWords(senders[0]?.count ?? 1)} from `;
  const tokens = senders.map((s, i) => (i > 0 && s.count > 1 ? `${s.count}× ${s.name}` : s.name));
  const n = tokens.length;
  const sep = w(', ');
  const comma = w(',');
  const more = (left: number) => (left === 0 ? 0 : w(` +${left}`));
  let first = prefix;
  let used = w(prefix);
  let placed = 0;
  while (placed < n) {
    const add = (placed === 0 ? 0 : sep) + w(tokens[placed]);
    if (used + add + (placed + 1 < n ? comma : 0) > room) break;
    if (placed > 0) first += ', ';
    first += tokens[placed];
    used += add;
    placed += 1;
  }
  if (placed === 0) first = first.trimEnd();
  else if (placed < n) first += ',';
  let second = '';
  const start = placed;
  used = 0;
  while (placed < n) {
    const add = (placed === start ? 0 : sep) + w(tokens[placed]);
    const forced = start === 0 && placed === 0;
    if (!forced && used + add + more(n - placed - 1) > room) break;
    if (placed > start) second += ', ';
    second += tokens[placed];
    used += add;
    placed += 1;
  }
  if (placed < n) second += second ? ` +${n - placed}` : `+${n - placed}`;
  return [first, second];
}

function wrapTwoLines(text: string, w: (text: string) => number, room: number): [string, string] {
  const words = text.split(' ').filter(Boolean);
  const space = w(' ');
  let used = 0;
  let split = 0;
  while (split < words.length) {
    const add = (split === 0 ? 0 : space) + w(words[split]);
    if (split > 0 && used + add > room) break;
    used += add;
    split += 1;
  }
  return [words.slice(0, split).join(' '), words.slice(split).join(' ')];
}

// ---- A bar ----

type Bar = {
  li: HTMLElement;
  head: HTMLElement;
  name: string;
  members?: string[];
  text: HTMLElement;
  words: HTMLElement;
  what?: Words;
  sent: number;
  shown: number;
  sentWords: string;
  said: string;
  fading: boolean;
  sentTimer: number;
  undoable: boolean; // true during the 2s media undo ring
  tick: number;
  nextTick: number;
  back: number;
  got: number;
  senders: Sender[];
  gotRun: number;
  toldAt: number;
  arrivalAt: number;
  demoTemp?: boolean;
};

const shownName = (name: string, members?: string[]) => (members ? `#${name.replace(/^#/, '')}` : name);

function barElement(name: string, color: number, members?: string[]) {
  const li = document.createElement('li');
  li.dataset.name = name;
  li.dataset.color = String(color);
  if (members) li.dataset.members = members.join(',');
  li.style.setProperty('--c', ROWS[color % ROWS.length]);
  li.innerHTML =
    `<span class="sw-act" aria-hidden="true">Sent Yo · 2m ago</span>` +
    `<span class="sw-btns" inert>${members ? '' : '<button type="button" class="sw-block" data-sw="block">Block</button>'}` +
    `<button type="button" class="sw-trash" data-sw="remove">${members ? 'Leave' : 'Trash'}</button></span>` +
    `<span class="head" role="button" tabindex="0"><span class="rec-fill" aria-hidden="true"></span><span class="words"><span class="text"></span></span></span>`;
  li.querySelector('.text')!.textContent = shownName(name, members);
  return li;
}

function chorus(members: string[]) {
  const shuffled = [...members].sort(() => Math.random() - 0.5);
  const some = shuffled.slice(0, 2 + Math.floor(Math.random() * (members.length - 1)));
  const from = [...some];
  for (let extra = Math.floor(Math.random() * 5); extra > 0; extra--) from.push(pick(some));
  return from.sort(() => Math.random() - 0.5);
}

export class YoPhone {
  readonly root: HTMLElement;
  private list?: HTMLUListElement;
  private bars = new Map<HTMLElement, Bar>();
  private add?: HTMLElement;
  private input?: HTMLInputElement;
  private hintTimer = 0;
  private push?: HTMLElement;
  private pushTimer = 0;
  private rising: Bar[] = [];
  private lastReply = 0;
  private visible = false;
  private screen: string;
  private swipedBar?: Bar;
  private suppressClick = false;
  private demoRun = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    this.screen = root.querySelector<HTMLElement>('.scene.on')?.dataset.screen ?? 'list';
    this.list = root.querySelector<HTMLUListElement>('.bars') ?? undefined;
    this.add = root.querySelector<HTMLElement>('.bars .add') ?? undefined;
    this.push = root.querySelector<HTMLElement>('.push') ?? undefined;
    root.querySelectorAll<HTMLElement>('.bars li[data-name]').forEach((li) => this.take(li));

    if ('interactive' in root.dataset) {
      root.addEventListener('pointerdown', (e) => {
        if (e.isTrusted) {
          this.keyboard = false;
          this.setGesture('none');
          this.stopDemo();
        }
      }, true);
      root.addEventListener('keydown', (e) => {
        if (e.isTrusted) {
          this.keyboard = true;
          this.stopDemo();
        }
      }, true);

      this.bindListInteractions();

      this.push?.addEventListener('click', () => this.hideBanner());
      root.querySelectorAll<HTMLElement>('.fab, .zoom').forEach((b) =>
        b.addEventListener('click', (e) => {
          if (e.detail !== 0) return;
          b.classList.add('pressed');
          setTimeout(() => b.classList.remove('pressed'), 150);
        }),
      );
      root.querySelector('.fab.cam')?.addEventListener('click', () => this.setCamera(!this.camera));
      root.querySelector('.fab.menu')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setMenu(!root.classList.contains('menu-open'));
      });
      root.querySelectorAll<HTMLButtonElement>('.pop button').forEach((b) =>
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          this.setMenu(false);
          if (b.dataset.do === 'invite') this.setInvite(true);
          else if (b.dataset.do === 'group') this.openSheet();
        }),
      );
      root.querySelector('.pop')?.addEventListener('keydown', (e) => {
        const key = (e as KeyboardEvent).key;
        if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
        e.preventDefault();
        const items = [...root.querySelectorAll<HTMLButtonElement>('.pop button:not([aria-disabled="true"])')];
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(at + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      });
      root.addEventListener('click', (e) => {
        if (!(e.target as HTMLElement).closest('.pop, .fab.menu')) this.setMenu(false);
      });
      root.querySelector('.scrim')?.addEventListener('click', () => {
        this.closeSheet();
        this.setPicker(false);
        this.setInvite(false);
      });
      root.querySelector('.group-sheet .sx')?.addEventListener('click', () => this.closeSheet());
      root.querySelector('.picker .sx')?.addEventListener('click', () => this.setPicker(false));
      root.querySelector('.invite-sheet .ix')?.addEventListener('click', () => this.setInvite(false));
      root.querySelector('.inv-btn')?.addEventListener('click', (e) => this.shareInvite(e.currentTarget as HTMLButtonElement));
      root.querySelector('.fab.flip')?.addEventListener('click', () => this.flip());
      root.querySelector('.zoom')?.addEventListener('click', () => this.nextZoom());
      root.querySelector('.fab.lib')?.addEventListener('click', () => this.setPicker(true));
      root.querySelectorAll<HTMLElement>('.grid li').forEach((li) =>
        li.addEventListener('click', () => this.pickPhoto(li.dataset.src!)),
      );
      root.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab') return;
        const open = root.classList.contains('picker-open')
          ? '.picker'
          : root.classList.contains('sheet-open')
            ? '.group-sheet'
            : root.classList.contains('invite-open')
              ? '.invite-sheet'
              : '';
        const sheet = open ? root.querySelector<HTMLElement>(open) : null;
        if (!sheet) return;
        const stops = [...sheet.querySelectorAll<HTMLElement>('button:not(:disabled), input')];
        if (!stops.length) return;
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at === -1 || at === stops.length - 1 ? 0 : at + 1);
        e.preventDefault();
        stops[next].focus();
      });
      root.querySelectorAll<HTMLAnchorElement>('[data-open-tech]').forEach((a) =>
        a.addEventListener('click', (e) => {
          const d = document.getElementById('tech-details') as HTMLDialogElement | null;
          if (!d) return;
          e.preventDefault();
          d.showModal();
        }),
      );
      root.querySelector('.screate')?.addEventListener('click', () => this.createGroup());
      root.querySelector('.gname')?.addEventListener('input', () => this.checkSheet());
      root.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (root.classList.contains('picker-open')) this.setPicker(false);
        else if (root.classList.contains('sheet-open')) this.closeSheet();
        else if (root.classList.contains('invite-open')) this.setInvite(false);
        else if (root.classList.contains('menu-open')) {
          this.setMenu(false);
          root.querySelector<HTMLElement>('.fab.menu')?.focus();
        } else if (this.swipedBar) this.closeSwipe();
        else if (this.camera) this.setCamera(false);
      });

      // Photo viewer hold & drag down to zoom
      this.bindPhotoViewer();
      // Widget buttons on s-widgets
      root.querySelectorAll<HTMLButtonElement>('[data-wid]').forEach((btn) => {
        const label = btn.textContent!;
        let t = 0;
        btn.addEventListener('click', () => {
          playClick();
          clearTimeout(t);
          btn.textContent = 'Sent Yo!';
          t = window.setTimeout(() => { btn.textContent = label; }, 1200);
        });
      });
    }

    const refit = () => this.bars.forEach((bar) => this.render(bar, ''));
    refit();
    if (this.list) new ResizeObserver(refit).observe(this.list);
    document.fonts?.ready.then(refit);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; }).observe(root);
    if ('autoplay' in root.dataset && !reduced()) this.ambient();
  }

  // ---- List interactions: tap, 2s undo ring, bar swipe (← Block/Trash, → activity), camera hold-to-film & zoom ----

  private bindListInteractions() {
    const list = this.list;
    if (!list) return;

    const tap = (li: HTMLElement | null, target?: HTMLElement) => {
      if (!li || li.classList.contains('ghost')) return;
      if (li === this.add) {
        this.closeSwipe();
        return this.openAdd();
      }
      this.closeAdd();
      const bar = this.bars.get(li);
      if (!bar) return;

      // Tapping an open swiped action button (Block / Trash / Leave)
      const swBtn = target?.closest<HTMLButtonElement>('button[data-sw]');
      if (swBtn) {
        playClick();
        this.removeBar(bar);
        return;
      }

      // If any bar is swiped open, a tap closes it and does nothing else (SwipeActions.swift)
      if (this.swipedBar) {
        this.closeSwipe();
        return;
      }

      // If the 2s media undo ring is spinning on this bar, tapping cancels the send!
      if (bar.undoable) {
        playClick();
        this.cancelMediaSend(bar);
        return;
      }

      this.send(bar, true, this.camera);
    };

    list.addEventListener('click', (e) => {
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      const target = e.target as HTMLElement;
      tap(target.closest('li'), target);
    });

    list.addEventListener('keydown', (e) => {
      const head = (e.target as HTMLElement).closest('.head[role="button"]');
      if (!head || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      tap(head.closest('li'));
    });

    // Pointer gesture handling on bars: horizontal swipe (normal list) or hold-to-record + slide-to-zoom (camera mode)
    list.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('button[data-sw], input')) return;
      const li = target.closest<HTMLElement>('li[data-name]');
      if (!li || li.classList.contains('ghost')) return;
      const bar = this.bars.get(li);
      if (!bar || bar.undoable) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const pw = this.root.clientWidth || 280;

      if (this.camera && !this.picked) {
        // Camera mode: hold (> 260ms) to film video, slide up/down while holding to zoom
        let filming = false;
        let sec = 0;
        let secTimer = 0;
        const holdTimer = window.setTimeout(() => {
          filming = true;
          this.suppressClick = true;
          playClick();
          this.told(bar);
          li.style.setProperty('--rec-dur', '10s');
          li.classList.remove('recording');
          void li.offsetWidth;
          li.classList.add('recording');
          bar.sentWords = '● 0:00';
          this.render(bar, '');
          secTimer = window.setInterval(() => {
            sec += 1;
            if (sec >= 10) finish();
            else {
              bar.sentWords = `● 0:0${sec}`;
              this.render(bar, '');
            }
          }, 1000);
        }, 260);

        const onMove = (ev: PointerEvent) => {
          const dy = startY - ev.clientY;
          if (!filming && Math.hypot(ev.clientX - startX, dy) > 14) {
            clearTimeout(holdTimer);
          }
          if (filming) {
            const z = Math.max(1, Math.min(3, 1 + dy / (pw * 0.42)));
            this.setContinuousZoom(z);
          }
        };

        const finish = () => {
          clearTimeout(holdTimer);
          clearInterval(secTimer);
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', finish);
          window.removeEventListener('pointercancel', finish);
          if (!filming) return;
          filming = false;
          li.classList.remove('recording');
          this.setZoom(1);
          this.sendMedia(bar, '🎥', true);
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
        return;
      }

      if (this.camera) return;

      // Normal list mode: horizontal bar swipe (right-to-left for Block & Trash / Leave, left-to-right for activity)
      const btnsEl = li.querySelector<HTMLElement>('.sw-btns');
      const scrW = this.root.querySelector<HTMLElement>('.screen')?.clientWidth || pw;
      const actionW = btnsEl?.getBoundingClientRect().width || (bar.members ? 0.27 : 0.54) * scrW;
      const startOpen = this.swipedBar === bar;
      if (this.swipedBar && this.swipedBar !== bar) this.closeSwipe();
      const base = startOpen ? -actionW : 0;
      let mode: 'undecided' | 'horiz' | 'vert' = 'undecided';
      let currentOffset = base;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (mode === 'undecided') {
          if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
          mode = Math.abs(dx) > Math.abs(dy) ? 'horiz' : 'vert';
          if (mode === 'horiz') {
            this.suppressClick = true;
            li.classList.add('dragging');
          }
        }
        if (mode !== 'horiz') return;
        const raw = base + dx;
        if (raw < -actionW) currentOffset = -actionW + (raw + actionW) / 3;
        else if (raw > pw * 0.58) currentOffset = pw * 0.58 + (raw - pw * 0.58) / 3;
        else currentOffset = raw;

        li.classList.toggle('peeking', currentOffset > 2);
        li.classList.toggle('swiping', currentOffset < -2);
        if (btnsEl && currentOffset < 0) {
          btnsEl.style.width = `${Math.max(actionW, -currentOffset + 1)}px`;
        }
        bar.head.style.transform = `translate3d(${currentOffset}px, 0, 0)`;
      };

      const onEnd = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        if (mode !== 'horiz') return;
        li.classList.remove('dragging', 'peeking');
        if (currentOffset < -actionW * 0.42) {
          this.openSwipeOn(bar, actionW);
        } else {
          this.closeSwipe(bar);
        }
        setTimeout(() => { this.suppressClick = false; }, 40);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    });
  }

  private openSwipeOn(bar: Bar, actionW?: number) {
    if (this.swipedBar && this.swipedBar !== bar) this.closeSwipe(this.swipedBar);
    const scrW = this.root.querySelector<HTMLElement>('.screen')?.clientWidth || 260;
    const btns = bar.li.querySelector<HTMLElement>('.sw-btns');
    if (btns) btns.style.removeProperty('width');
    const w = actionW ?? (btns?.getBoundingClientRect().width || (bar.members ? 0.27 : 0.54) * scrW);
    this.swipedBar = bar;
    bar.li.classList.remove('peeking', 'dragging');
    bar.li.classList.add('swiping', 'swiped-open');
    if (btns) {
      btns.inert = false;
      btns.style.width = `${Math.ceil(w) + 1}px`;
    }
    bar.head.style.transform = `translate3d(${-Math.floor(w)}px, 0, 0)`;
  }

  closeSwipe(target?: Bar) {
    const bar = target ?? this.swipedBar;
    if (!bar) return;
    if (this.swipedBar === bar) this.swipedBar = undefined;
    bar.li.classList.remove('dragging', 'peeking', 'swiping', 'swiped-open');
    const btns = bar.li.querySelector<HTMLElement>('.sw-btns');
    if (btns) {
      btns.inert = true;
      btns.style.removeProperty('width');
    }
    bar.head.style.transform = '';
  }

  private removeBar(bar: Bar) {
    this.closeSwipe(bar);
    // Keep at least 3 bars so the playground stays playable
    if (this.order().length <= 3) return;
    this.bars.delete(bar.li);
    if (reduced()) {
      bar.li.remove();
      return;
    }
    const h = bar.li.offsetHeight;
    bar.li.animate(
      [
        { height: `${h}px`, opacity: 1 },
        { height: '0px', opacity: 0 },
      ],
      { duration: 240, easing: ease },
    ).finished.then(() => bar.li.remove());
  }

  private bindPhotoViewer() {
    const pv = this.root.querySelector<HTMLElement>('.s-photo-view');
    if (!pv) return;
    const img = pv.querySelector<HTMLElement>('.pv-img')!;
    pv.querySelector('.pv-close')?.addEventListener('click', () => this.show('list'));
    pv.querySelector('.pv-canvas')?.addEventListener('pointerdown', (e) => {
      const startY = (e as PointerEvent).clientY;
      const pw = this.root.clientWidth || 280;
      pv.classList.add('pv-dragging');
      const move = (ev: PointerEvent) => {
        const dy = Math.max(0, ev.clientY - startY);
        const z = 1.05 + Math.min(1.15, dy / (pw * 0.45));
        img.style.setProperty('--pv-zoom', z.toFixed(2));
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        pv.classList.remove('pv-dragging');
        img.style.removeProperty('--pv-zoom');
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
  }

  private take(li: HTMLElement) {
    const bar: Bar = {
      li,
      head: li.querySelector('.head')!,
      name: li.dataset.name!,
      members: li.dataset.members?.split(',').filter(Boolean),
      text: li.querySelector('.text')!,
      words: li.querySelector('.words')!,
      sent: 0, shown: 0, sentWords: '', said: 'name', fading: false,
      sentTimer: 0, undoable: false, tick: 0, nextTick: 0, back: 0, got: 0, senders: [], gotRun: 0, toldAt: 0, arrivalAt: 0,
    };
    this.bars.set(li, bar);
    return bar;
  }

  private order() {
    return [...(this.list?.querySelectorAll<HTMLElement>(':scope > li[data-name]:not(.ghost)') ?? [])]
      .map((li) => this.bars.get(li)!)
      .filter(Boolean);
  }

  /** Show one of the phone's screens. */
  show(screen: string) {
    if (screen !== 'list' && this.camera) this.setCamera(false);
    if (screen !== 'list') {
      this.setGesture('none');
      this.closeSwipe();
      this.setInvite(false);
      this.closeSheet();
    }
    if (screen !== 'siri') delete this.root.dataset.siriGlow;
    else this.root.dataset.siriGlow = '';
    if (screen === this.screen) return;
    this.screen = screen;
    this.root.querySelectorAll<HTMLElement>('.scene').forEach((s) => {
      s.classList.toggle('on', s.dataset.screen === screen);
      s.inert = s.dataset.screen !== screen;
    });
  }

  /** Show or clear a tutorial gesture hint ('none' | 'tap' | 'swipe') over the list screen. */
  setGesture(kind: 'none' | 'tap' | 'swipe') {
    if (kind === 'none') delete this.root.dataset.gesture;
    else this.root.dataset.gesture = kind;
  }

  // ---- Sending ----

  private sequence = 0;

  private animate(el: HTMLElement, name: string) {
    el.classList.remove('fresh', 'knock');
    void el.offsetWidth;
    el.classList.add(name);
  }

  private told(bar: Bar) {
    bar.toldAt = ++this.sequence;
    bar.got = 0;
    bar.senders = [];
    bar.fading = false;
    bar.gotRun += 1;
  }

  private render(bar: Bar, come = 'fresh') {
    const sent = bar.sentWords === 'yo' ? sentWords(bar.shown) : bar.sentWords;
    const yos = bar.got > 0 && bar.arrivalAt > bar.toldAt;
    const said = yos ? 'got' : sent ? 'sent' : 'name';
    let what: Words;
    if (said === 'sent') what = { kind: 'title', text: sent };
    else if (said === 'name') what = { kind: 'title', text: shownName(bar.name, bar.members) };
    else if (!bar.members) what = { kind: 'arrival', count: bar.got, name: bar.name };
    else if (bar.senders.length > 1) what = { kind: 'senders', senders: [...bar.senders].reverse() };
    else what = { kind: 'arrival', count: bar.senders[0]?.count ?? bar.got, name: bar.senders[0]?.name ?? 'Someone' };
    this.lay(bar, what);
    if (said !== bar.said && come) this.animate(bar.words, said === 'got' ? come : 'fresh');
    bar.said = said;
    bar.words.classList.toggle('fading', bar.fading && said === 'got');
  }

  private lay(bar: Bar, what: Words) {
    bar.what = what;
    const pw = bar.li.clientWidth;
    const big = parseFloat(getComputedStyle(bar.li).fontSize);
    const line = what.kind === 'title' ? what.text : what.kind === 'arrival' ? `${yoWords(what.count)} from ${what.name}` : '';
    const room = pw * (1 - 2 * MARGIN);
    if (!pw || !big || (line && widthOf(line, big) + pw * SLACK <= room)) {
      bar.text.classList.remove('small');
      bar.text.textContent = line || (what.kind === 'senders' ? `Yo from ${what.senders.map((s) => s.name).join(', ')}` : '');
      return;
    }
    const small = big * SMALL;
    const w = (t: string) => widthOf(t, small);
    let lines: string[];
    if (what.kind === 'title') lines = w(line) <= room ? [line] : wrapTwoLines(line, w, room);
    else if (what.kind === 'arrival') lines = flowTwoLines([{ name: what.name, count: what.count }], w, room);
    else lines = flowTwoLines(what.senders, w, room);
    bar.text.classList.add('small');
    bar.text.replaceChildren(
      ...lines.filter(Boolean).map((l) => {
        const span = Object.assign(document.createElement('span'), { className: 'ln', textContent: l });
        const width = w(l);
        if (width > room) span.style.fontSize = `${Math.max(0.5, room / width) * 100}%`;
        return span;
      }),
    );
  }

  private send(bar: Bar, user: boolean, photo = false) {
    if (user && !photo) {
      playClick();
      navigator.vibrate?.(30);
    }
    this.told(bar);
    if (photo) return this.sendMedia(bar, '📷', user);
    bar.sent += 1;
    if (bar.sentWords !== 'yo') {
      bar.sentWords = 'yo';
      bar.shown = 1;
      bar.nextTick = performance.now() + 200;
      this.render(bar);
    } else {
      this.render(bar);
      clearTimeout(bar.tick);
      bar.tick = window.setTimeout(() => {
        bar.shown = bar.sent;
        this.render(bar);
        bar.nextTick = performance.now() + 200;
      }, Math.max(0, bar.nextTick - performance.now()));
    }
    clearTimeout(bar.sentTimer);
    bar.sentTimer = window.setTimeout(() => this.sentOver(bar, true), SENT_SECONDS * 1000);
    if (user) this.replyLater(bar, 0);
  }

  private replyLater(bar: Bar, after: number) {
    if (bar.back) return;
    const now = performance.now();
    const [least, most] = REPLY_SECONDS;
    const due = Math.max(
      now + after + (least + Math.random() * (most - least)) * 1000,
      this.lastReply + (REPLY_GAP_SECONDS + Math.random() * 0.7) * 1000,
    );
    const from = bar.members ? chorus(bar.members) : [undefined];
    this.lastReply = due + (from.length - 1) * BURST_GAP_SECONDS * 1000;
    bar.back = window.setTimeout(() => this.burst(bar, from), due - now);
  }

  private async burst(bar: Bar, from: (string | undefined)[]) {
    bar.back ||= -1;
    for (const [i, member] of from.entries()) {
      if (i) await wait((BURST_GAP_SECONDS * 0.6 + Math.random() * BURST_GAP_SECONDS * 0.8) * 1000);
      this.receive(bar, member);
    }
    bar.back = 0;
  }

  /** Photo or video send in camera mode: "Sending 📷/🎥" with cancelable 2s undo ring → "Sent 📷/🎥". */
  private sendMedia(bar: Bar, icon: '📷' | '🎥', user: boolean, keepPicked = false) {
    if (user && icon === '📷' && !this.picked) playShutter();
    const flash = this.root.querySelector<HTMLElement>('.flash');
    if (flash && !reduced() && icon === '📷' && !this.picked) {
      flash.classList.remove('go');
      void flash.offsetWidth;
      flash.classList.add('go');
    }
    if (!keepPicked) this.unpick();
    bar.sent += 1;
    bar.undoable = true;
    bar.sentWords = `Sending ${icon}`;
    this.render(bar);
    bar.head.querySelector('.ring')?.remove();
    bar.head.insertAdjacentHTML('afterbegin', '<svg class="ring" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9"/></svg>');
    clearTimeout(bar.sentTimer);
    bar.sentTimer = window.setTimeout(() => {
      bar.undoable = false;
      bar.head.querySelector('.ring')?.remove();
      bar.sentWords = `Sent ${icon}`;
      this.render(bar);
      bar.sentTimer = window.setTimeout(() => this.sentOver(bar, true), SENT_SECONDS * 1000);
      if (user) this.replyLater(bar, 0);
    }, 2000);
  }

  private cancelMediaSend(bar: Bar) {
    clearTimeout(bar.sentTimer);
    bar.undoable = false;
    bar.sent = 0;
    bar.shown = 0;
    bar.sentWords = '';
    bar.head.querySelector('.ring')?.remove();
    this.render(bar);
  }

  // ---- Camera mode, Invite, Add Group ----

  private camera = false;

  setCamera(on: boolean) {
    if (this.camera === on) return;
    this.camera = on;
    this.closeAdd();
    this.closeSwipe();
    this.setMenu(false);
    this.setInvite(false);
    if (on) {
      this.root.querySelectorAll<HTMLImageElement>('.live').forEach((img) => { if (!img.src) img.src = img.dataset.src!; });
    } else {
      this.unpick();
      this.setPicker(false);
    }
    this.root.classList.toggle('camera', on);
    this.root.querySelector('.fab.cam')?.setAttribute('aria-label', on ? 'Close Camera' : 'Camera');
    this.syncControls();
  }

  private syncControls() {
    const c = this.root.classList;
    const set = (sel: string, off: boolean) => { const el = this.root.querySelector<HTMLElement>(sel); if (el) el.inert = off; };
    set('.fab.menu', this.camera);
    set('.fab.lib', !this.camera);
    set('.fab.flip', !this.camera);
    set('.zoom', !this.camera || c.contains('front') || c.contains('has-picked'));
  }

  private zooms = [0.5, 1, 2, 3];
  private zoomAt = 1;

  private setZoom(i: number) {
    this.zoomAt = i;
    const z = this.zooms[i];
    const label = `${z}×`;
    const button = this.root.querySelector<HTMLElement>('.zoom');
    if (button) { button.textContent = label; button.setAttribute('aria-label', `Zoom ${label}`); }
    this.root.querySelector<HTMLElement>('.lens')?.style.setProperty('--zoom', String([1, 1.3, 1.9, 2.6][i]));
  }

  private setContinuousZoom(z: number) {
    const label = `${z.toFixed(1)}×`;
    const button = this.root.querySelector<HTMLElement>('.zoom');
    if (button) button.textContent = label;
    this.root.querySelector<HTMLElement>('.lens')?.style.setProperty('--zoom', (1.3 * z).toFixed(2));
  }

  private nextZoom() {
    this.setZoom((this.zoomAt + 1) % this.zooms.length);
  }

  private flip() {
    const bg = this.root.querySelector<HTMLElement>('.cambg');
    const swap = () => { this.root.classList.toggle('front'); this.setZoom(1); this.syncControls(); };
    if (!bg || reduced()) return swap();
    bg.animate(
      [
        { transform: 'perspective(900px) rotateY(0deg)', filter: 'blur(0)' },
        { transform: 'perspective(900px) rotateY(90deg)', filter: 'blur(6px)', offset: 0.5 },
        { transform: 'perspective(900px) rotateY(0deg)', filter: 'blur(0)' },
      ],
      { duration: 520, easing: 'ease-in-out' },
    );
    setTimeout(swap, 260);
  }

  private keyboard = false;
  private opener?: HTMLElement;

  private keepOpener(fallback?: HTMLElement | null) {
    const active = document.activeElement as HTMLElement | null;
    this.opener = (active && this.root.contains(active) && !active.closest('.pop') ? active : fallback) ?? undefined;
  }

  private backToOpener() {
    const opener = this.opener;
    this.opener = undefined;
    if (this.keyboard && opener?.isConnected && !opener.closest('[inert]')) opener.focus({ preventScroll: true });
    else if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  private setInvite(open: boolean) {
    const was = this.root.classList.contains('invite-open');
    if (open === was) return;
    if (open && this.camera) this.setCamera(false);
    this.root.classList.toggle('invite-open', open);
    const sheet = this.root.querySelector<HTMLElement>('.invite-sheet');
    if (sheet) sheet.inert = !open;
    if (open) {
      this.keepOpener(this.root.querySelector<HTMLElement>('.fab.menu'));
      if (this.keyboard) sheet?.querySelector<HTMLElement>('.inv-btn')?.focus({ preventScroll: true });
    } else this.backToOpener();
  }

  private async shareInvite(btn: HTMLButtonElement) {
    if (navigator.share) {
      try { await navigator.share({ text: 'Yo! https://justyo.co' }); } catch {}
      return;
    }
    try { await navigator.clipboard.writeText('https://justyo.co'); } catch {}
    btn.textContent = 'Copied ✓';
    setTimeout(() => { btn.textContent = 'Share Invite'; }, 1200);
  }

  private setPicker(open: boolean) {
    const was = this.root.classList.contains('picker-open');
    if (open === was) return;
    if (open) {
      this.root.querySelectorAll<HTMLElement>('.grid li').forEach((li) => {
        if (!li.style.backgroundImage) li.style.backgroundImage = `url("${li.dataset.src}")`;
      });
    }
    this.root.classList.toggle('picker-open', open);
    const picker = this.root.querySelector<HTMLElement>('.picker');
    if (picker) picker.inert = !open;
    if (open) {
      this.keepOpener(this.root.querySelector<HTMLElement>('.fab.lib'));
      if (this.keyboard) picker?.querySelector<HTMLElement>('.grid button')?.focus({ preventScroll: true });
    } else this.backToOpener();
  }

  private picked?: string;

  private pickPhoto(src: string) {
    this.picked = src;
    this.root.querySelector<HTMLImageElement>('.picked')!.src = src;
    this.root.querySelector<HTMLImageElement>('.lib .thumb')!.src = src;
    this.root.classList.add('has-picked');
    this.root.querySelector('.camhint')!.textContent = 'Tap friends to send this photo';
    this.syncControls();
    this.setPicker(false);
  }

  private unpick() {
    if (!this.picked) return;
    this.picked = undefined;
    this.root.classList.remove('has-picked');
    this.root.querySelector('.camhint')!.textContent = 'Tap a name · Hold for video';
    this.syncControls();
  }

  private setMenu(open: boolean) {
    this.root.classList.toggle('menu-open', open);
    this.root.querySelector('.fab.menu')?.setAttribute('aria-expanded', String(open));
    const pop = this.root.querySelector<HTMLElement>('.pop');
    if (pop) pop.inert = !open;
    if (open && this.keyboard) pop?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  private chosen = new Set<string>();

  private openSheet() {
    this.keepOpener(this.root.querySelector<HTMLElement>('.fab.menu'));
    if (this.camera) this.setCamera(false);
    this.chosen.clear();
    const pickList = this.root.querySelector<HTMLElement>('.pick')!;
    pickList.replaceChildren(
      ...this.order().filter((b) => !b.members).map((b) => {
        const li = document.createElement('li');
        li.style.setProperty('--c', ROWS[Number(b.li.dataset.color)]);
        li.innerHTML = '<button type="button" aria-pressed="false"><span class="dot"></span><span class="nm"></span><span class="ck" aria-hidden="true">✓</span></button>';
        li.querySelector('.nm')!.textContent = b.name;
        const choice = li.querySelector('button')!;
        choice.addEventListener('click', () => {
          if (this.chosen.has(b.name)) this.chosen.delete(b.name);
          else if (this.chosen.size < 19) this.chosen.add(b.name);
          li.classList.toggle('on', this.chosen.has(b.name));
          choice.setAttribute('aria-pressed', String(this.chosen.has(b.name)));
          this.checkSheet();
        });
        return li;
      }),
    );
    const name = this.root.querySelector<HTMLInputElement>('.gname')!;
    name.value = '';
    this.checkSheet();
    this.root.classList.add('sheet-open');
    this.root.querySelector<HTMLElement>('.group-sheet')!.inert = false;
    setTimeout(() => name.focus({ preventScroll: true }), reduced() ? 0 : 350);
  }

  private closeSheet() {
    if (!this.root.classList.contains('sheet-open')) return;
    this.root.classList.remove('sheet-open');
    const sheet = this.root.querySelector<HTMLElement>('.group-sheet');
    if (sheet) sheet.inert = true;
    this.backToOpener();
  }

  private checkSheet() {
    const name = this.root.querySelector<HTMLInputElement>('.gname')!;
    while (new TextEncoder().encode(name.value).length > 32) name.value = graphemes(name.value).slice(0, -1).join('');
    this.root.querySelector<HTMLButtonElement>('.screate')!.disabled = !name.value.trim() || this.chosen.size === 0;
  }

  private createGroup() {
    const name = this.root.querySelector<HTMLInputElement>('.gname')!.value.trim().toUpperCase();
    if (!name || !this.chosen.size) return;
    const members = [...this.chosen].sort();
    this.closeSheet();
    const li = barElement(name, this.nextColor(), members);
    this.take(li);
    setTimeout(() => {
      this.slideIn(li, [...this.list!.children].filter((el) => !el.classList.contains('ghost')) as HTMLElement[]);
      this.add!.style.setProperty('--c', ROWS[this.nextColor()]);
    }, reduced() ? 0 : 300);
  }

  private sentOver(bar: Bar, thenOnTop: boolean) {
    clearTimeout(bar.tick);
    bar.sent = 0;
    bar.shown = 0;
    bar.nextTick = 0;
    bar.undoable = false;
    bar.sentWords = '';
    this.render(bar);
    if (thenOnTop) this.rise(bar);
  }

  private get sending() {
    return [...this.bars.values()].some((b) => b.sent > 0);
  }

  // ---- Receiving ----

  private receive(bar: Bar, member?: string) {
    if (!bar.li.isConnected) return;
    if (heard()) playYo({ overlap: true, user: false });
    this.banner(member ? `${member} @ ${bar.name}` : bar.name);
    const run = ++bar.gotRun;
    const fresh = bar.got === 0 || bar.fading;
    if (fresh) {
      bar.got = 0;
      bar.senders = [];
      bar.said = '';
    }
    bar.got += 1;
    bar.fading = false;
    if (member) {
      const at = bar.senders.findIndex((s) => s.name === member);
      const sender = at >= 0 ? bar.senders.splice(at, 1)[0] : { name: member, count: 0 };
      sender.count += 1;
      bar.senders.push(sender);
    }
    bar.arrivalAt = ++this.sequence;
    this.render(bar, 'knock');
    this.rise(bar);
    this.settle(bar, run);
  }

  private async settle(bar: Bar, run: number) {
    await wait(YO_SOLID_SECONDS * 1000);
    if (bar.gotRun !== run) return;
    bar.fading = true;
    this.render(bar);
    await wait((YO_SECONDS - YO_SOLID_SECONDS) * 1000);
    if (bar.gotRun !== run) return;
    bar.got = 0;
    bar.senders = [];
    bar.fading = false;
    this.render(bar);
  }

  private banner(from: string) {
    if (!this.push || this.screen !== 'list') return;
    this.push.querySelector('.who')!.textContent = from;
    this.push.classList.add('in');
    clearTimeout(this.pushTimer);
    this.pushTimer = window.setTimeout(() => this.hideBanner(), 2600);
  }

  private hideBanner() {
    clearTimeout(this.pushTimer);
    this.push?.classList.remove('in');
  }

  private turns = 0;

  private async ambient() {
    await wait(2500 + Math.random() * 2000);
    for (;;) {
      if (this.visible && !document.hidden && this.screen === 'list' && !this.input && !this.swipedBar && !this.demoActive) {
        const calm = this.order().slice(1).filter((b) => !b.sent && !b.got && !b.back);
        const groups = calm.filter((b) => b.members && b.members.length > 1);
        const turn = ++this.turns % 3 === 0 && groups.length;
        const friends = calm.filter((b) => !b.members);
        const bar = turn ? pick(groups) : friends.length ? pick(friends) : calm.length ? pick(calm) : undefined;
        if (bar) this.burst(bar, bar.members ? (turn ? chorus(bar.members) : [pick(bar.members)]) : [undefined]);
      }
      await wait(5000 + Math.random() * 3500);
    }
  }

  // ---- Going on top ----

  private async rise(bar: Bar) {
    this.rising = this.rising.filter((b) => b !== bar);
    this.rising.push(bar);
    if (this.rising.length > 1) return;
    await wait(300);
    while (this.sending) await wait(200);
    const going = this.rising;
    this.rising = [];
    going.forEach((b) => this.toTop(b));
  }

  private toTop(bar: Bar) {
    const list = this.list;
    if (!list || list.firstElementChild === bar.li) return;
    const rows = [...list.children].filter((el) => !el.classList.contains('ghost')) as HTMLElement[];
    const above = rows.slice(0, rows.indexOf(bar.li));
    if (reduced()) {
      list.prepend(bar.li);
      return;
    }
    const ghost = bar.li.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost');
    ghost.inert = true;
    ghost.style.top = `${bar.li.offsetTop}px`;
    list.append(ghost);
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out' }).finished.then(() => ghost.remove());
    this.slideIn(bar.li, above);
  }

  private slideIn(li: HTMLElement, moving: HTMLElement[]) {
    this.list!.prepend(li);
    this.list!.scrollTo({ top: 0 });
    const bar = this.bars.get(li);
    if (bar && !bar.what) this.render(bar, '');
    if (reduced()) return;
    const h = li.offsetHeight;
    const timing = { duration: 350, easing: ease };
    moving.forEach((el) => el.animate([{ transform: `translateY(${-h}px)` }, { transform: 'none' }], timing));
    li.animate([{ transform: 'translateY(-100%)', opacity: 0 }, { transform: 'none', opacity: 1 }], timing);
  }

  // ---- "+": Add Friend ----

  private nextColor() {
    const used = new Map<number, number>();
    this.order().forEach((b) => { const c = Number(b.li.dataset.color); used.set(c, (used.get(c) ?? 0) + 1); });
    let best = 0;
    for (let c = 1; c < ROWS.length; c++) if ((used.get(c) ?? 0) < (used.get(best) ?? 0)) best = c;
    return best;
  }

  private addByKeyboard = false;

  private openAdd(focusInput = true) {
    const add = this.add;
    if (!add) return;
    if (this.input) {
      if (focusInput) this.input.focus({ preventScroll: true });
      return;
    }
    this.addByKeyboard = this.keyboard;
    add.classList.add('adding');
    const input = document.createElement('input');
    Object.assign(input, { type: 'text', placeholder: 'Name', autocomplete: 'off', spellcheck: false, enterKeyHint: 'done' });
    input.setAttribute('autocapitalize', 'characters');
    input.setAttribute('aria-label', 'Add a friend by name');
    input.addEventListener('input', () => {
      const clean = canonical(input.value);
      if (clean !== input.value) input.value = clean;
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.submit(); }
      if (e.key === 'Escape') { e.preventDefault(); this.closeAdd(); }
    });
    input.addEventListener('blur', () => setTimeout(() => { if (!this.demoActive && document.activeElement !== input) this.closeAdd(); }, 0));
    const head = add.querySelector<HTMLElement>('.head')!;
    head.removeAttribute('role');
    head.removeAttribute('tabindex');
    head.removeAttribute('aria-label');
    head.replaceChildren(input);
    this.input = input;
    if (focusInput) input.focus({ preventScroll: true });
  }

  private closeAdd() {
    const add = this.add;
    if (!add || !this.input) return;
    clearTimeout(this.hintTimer);
    const focused = document.activeElement === this.input && this.addByKeyboard;
    this.input = undefined;
    add.classList.remove('adding');
    const head = add.querySelector<HTMLElement>('.head')!;
    head.innerHTML = '<span class="words"><span class="text">+</span></span>';
    head.tabIndex = 0;
    head.setAttribute('role', 'button');
    head.setAttribute('aria-label', 'Add Friend');
    if (focused) head.focus({ preventScroll: true });
  }

  private hint(text: string) {
    const input = this.input!;
    input.value = '';
    input.placeholder = text;
    if (!reduced()) {
      this.add!.animate(
        [{ transform: 'none' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }],
        { duration: 380, easing: 'ease-out' },
      );
    }
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => { if (this.input === input) input.placeholder = 'Name'; }, 1500);
  }

  private submit() {
    const name = canonical(this.input?.value ?? '').toUpperCase();
    if (!name) return this.closeAdd();
    if (graphemes(name).length < 4) return this.hint('4–16 chars');
    const known = this.order().find((b) => !b.members && skeleton(b.name) === skeleton(name));
    this.closeAdd();
    if (known) {
      if (!known.sent) {
        this.told(known);
        known.sentWords = 'Already Added';
        this.render(known);
        clearTimeout(known.sentTimer);
        known.sent = 0;
        known.sentTimer = window.setTimeout(() => this.sentOver(known, false), SENT_SECONDS * 1000);
      }
      known.li.scrollIntoView({ block: 'nearest' });
      return;
    }
    const color = this.nextColor();
    const li = barElement(name, color);
    this.take(li);
    this.slideIn(li, [...this.list!.children].filter((el) => !el.classList.contains('ghost')) as HTMLElement[]);
    this.add!.style.setProperty('--c', ROWS[this.nextColor()]);
  }

  // ---- Unified Tutorial Demo Engine (/p/how-to): drives this real YoPhone + floating pointer ----

  private demoActive = false;

  stopDemo() {
    this.demoRun += 1;
    this.demoActive = false;
    const ptr = this.root.querySelector<HTMLElement>('.demo-ptr');
    const rail = this.root.querySelector<HTMLElement>('.dp-rail');
    ptr?.classList.remove('on');
    rail?.classList.remove('on');
    // Remove any temporary service demo bars
    for (const [li, bar] of this.bars) {
      if (bar.demoTemp) {
        this.bars.delete(li);
        li.remove();
      }
    }
  }

  private cleanForDemo() {
    this.setGesture('none');
    this.closeSwipe();
    this.closeAdd();
    this.setMenu(false);
    this.setInvite(false);
    this.closeSheet();
    this.setPicker(false);
    this.unpick();
    this.setZoom(1);
    this.list?.scrollTo({ top: 0 });
    this.bars.forEach((b) => {
      clearTimeout(b.sentTimer);
      clearTimeout(b.tick);
      b.li.classList.remove('recording');
      b.head.querySelector('.ring')?.remove();
      b.undoable = false;
      b.sent = 0;
      b.shown = 0;
      b.sentWords = '';
      b.got = 0;
      b.senders = [];
      b.fading = false;
      this.render(b, '');
    });
  }

  private pointOn(el: Element | null | undefined, rx = 0.5, ry = 0.5): [number, number] {
    const scr = this.root.querySelector<HTMLElement>('.screen');
    if (!scr || !el) return [0.5, 0.5];
    const sr = scr.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (!sr.width || !sr.height) return [0.5, 0.5];
    return [
      (er.left - sr.left + er.width * rx) / sr.width,
      (er.top - sr.top + er.height * ry) / sr.height,
    ];
  }

  private movePtr(xRatio: number, yRatio: number, press = false, ripple = false) {
    const scr = this.root.querySelector<HTMLElement>('.screen');
    const ptr = this.root.querySelector<HTMLElement>('.demo-ptr');
    const hand = this.root.querySelector<HTMLElement>('.dp-hand');
    const ring = this.root.querySelector<HTMLElement>('.dp-ring');
    if (!scr || !ptr || !hand || !ring) return;
    const w = scr.clientWidth;
    const h = scr.clientHeight;
    const x = w * xRatio;
    const y = h * yRatio;
    ptr.classList.add('on');
    hand.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${press ? 0.85 : 1})`;
    if (ripple && !reduced()) {
      ring.style.setProperty('--rx', `${x}px`);
      ring.style.setProperty('--ry', `${y}px`);
      ring.classList.remove('pop');
      void ring.offsetWidth;
      ring.classList.add('pop');
    }
  }

  private showRail(xRatio: number, topRatio: number, heightRatio: number) {
    const scr = this.root.querySelector<HTMLElement>('.screen');
    const rail = this.root.querySelector<HTMLElement>('.dp-rail');
    if (!scr || !rail) return;
    rail.style.left = `${scr.clientWidth * xRatio}px`;
    rail.style.top = `${scr.clientHeight * topRatio}px`;
    rail.style.height = `${scr.clientHeight * heightRatio}px`;
    rail.classList.add('on');
  }

  private ensureTempBar(name: string, colorIdx: number) {
    const li = barElement(name, colorIdx);
    const bar = this.take(li);
    bar.demoTemp = true;
    this.list?.prepend(li);
    this.render(bar, '');
    return bar;
  }

  /** Run a live, looping tutorial demonstration on this real YoPhone. */
  async playDemo(topic: string) {
    this.stopDemo();
    const run = ++this.demoRun;
    this.demoActive = true;
    const alive = () => this.demoRun === run;
    const pause = async (ms: number) => { await wait(ms); return alive(); };

    this.cleanForDemo();

    // Static / self-animated screens (FAQ & system screens)
    if (topic === 'faq-what' || topic === 'faq-who' || topic === 'faq-free') {
      this.setCamera(false);
      this.show('list');
      this.setGesture('tap');
      return;
    }
    if (topic === 'faq-encrypted') {
      this.setCamera(false);
      this.show('code');
      return;
    }
    if (topic === 'faq-usernames') {
      this.setCamera(false);
      this.show('signup');
      return;
    }
    if (topic === 'siri-action') {
      this.setCamera(false);
      this.show('siri');
      return;
    }
    if (topic === 'link-device') {
      this.setCamera(false);
      this.show('devices');
      return;
    }
    if (topic === 'passkeys-backup') {
      this.setCamera(false);
      this.show('passkeys');
      return;
    }
    if (topic === 'apple-watch') {
      this.setCamera(false);
      this.show('list');
      return;
    }

    if (reduced()) {
      // Clear static state when reduced motion is active
      if (topic === 'send-photo' || topic === 'undo-photo' || topic === 'send-video' || topic === 'zoom-video' || topic === 'share-many') {
        this.show('list');
        this.setCamera(true);
      } else if (topic === 'hold-zoom') {
        this.show('photo-view');
      } else if (topic === 'widgets-lock') {
        this.show('widgets');
      } else {
        this.show('list');
        this.setCamera(false);
        if (topic === 'swipe-bar') {
          const bar = this.order()[1] ?? this.order()[0];
          if (bar) this.openSwipeOn(bar);
        } else if (topic === 'invite-friend') {
          this.setInvite(true);
        } else if (topic === 'create-group') {
          this.openSheet();
        }
      }
      return;
    }

    // Looping live animations on the real YoPhone
    while (alive()) {
      this.cleanForDemo();

      if (topic === 'send-yo') {
        this.setCamera(false);
        this.show('list');
        const bar = this.order()[1] ?? this.order()[0];
        const [bx, by] = this.pointOn(bar.head, 0.5, 0.5);
        this.movePtr(bx + 0.04, by + 0.03, false);
        if (!(await pause(450))) return;
        this.movePtr(bx, by, true, true);
        bar.sentWords = 'yo';
        bar.shown = 1;
        this.render(bar);
        if (!(await pause(650))) return;
        this.movePtr(bx, by, true, true);
        bar.shown = 2;
        this.render(bar);
        this.movePtr(bx + 0.04, by + 0.03, false);
        if (!(await pause(1500))) return;
      } else if (topic === 'add-friend') {
        this.setCamera(false);
        this.show('list');
        this.list?.scrollTo({ top: this.list.scrollHeight });
        const [ax, ay] = this.pointOn(this.add, 0.5, 0.5);
        this.movePtr(ax + 0.05, ay + 0.03, false);
        if (!(await pause(450))) return;
        this.movePtr(ax, ay, true, true);
        this.openAdd(false);
        if (!(await pause(350))) return;
        for (const ch of ['A', 'L', 'E', 'X']) {
          if (!this.input) break;
          this.input.value += ch;
          if (!(await pause(200))) return;
        }
        if (!(await pause(1100))) return;
        this.closeAdd();
      } else if (topic === 'invite-friend') {
        this.setCamera(false);
        this.show('list');
        const menuFab = this.root.querySelector<HTMLElement>('.fab.menu');
        const [mx, my] = this.pointOn(menuFab, 0.5, 0.5);
        this.movePtr(mx + 0.05, my - 0.02, false);
        if (!(await pause(450))) return;
        this.movePtr(mx, my, true, true);
        this.setMenu(true);
        if (!(await pause(550))) return;
        const invItem = this.root.querySelector<HTMLElement>('.pop button[data-do="invite"]');
        const [ix, iy] = this.pointOn(invItem, 0.5, 0.5);
        this.movePtr(ix, iy, true, true);
        this.setMenu(false);
        this.setInvite(true);
        if (!(await pause(450))) return;
        const shareBtn = this.root.querySelector<HTMLElement>('.inv-btn');
        const [sx, sy] = this.pointOn(shareBtn, 0.5, 0.5);
        this.movePtr(sx + 0.04, sy + 0.02, false);
        if (!(await pause(1700))) return;
      } else if (topic === 'create-group') {
        this.setCamera(false);
        this.show('list');
        const menuFab = this.root.querySelector<HTMLElement>('.fab.menu');
        const [mx, my] = this.pointOn(menuFab, 0.5, 0.5);
        this.movePtr(mx + 0.05, my - 0.02, false);
        if (!(await pause(450))) return;
        this.movePtr(mx, my, true, true);
        this.setMenu(true);
        if (!(await pause(550))) return;
        const grpItem = this.root.querySelector<HTMLElement>('.pop button[data-do="group"]');
        const [gx, gy] = this.pointOn(grpItem, 0.5, 0.5);
        this.movePtr(gx, gy, true, true);
        this.setMenu(false);
        this.openSheet();
        const gname = this.root.querySelector<HTMLInputElement>('.gname');
        if (gname) gname.value = 'WEEKEND';
        this.root.querySelectorAll<HTMLElement>('.pick li').forEach((li, idx) => {
          if (idx < 2) li.classList.add('on');
        });
        this.checkSheet();
        if (!(await pause(450))) return;
        const createBtn = this.root.querySelector<HTMLElement>('.screate');
        const [cx, cy] = this.pointOn(createBtn, 0.5, 0.5);
        this.movePtr(cx, cy + 0.02, false);
        if (!(await pause(1700))) return;
      } else if (topic === 'swipe-bar') {
        // Right-to-left swipe (←) on MIA revealing Block (grey) & Trash (red) on the right!
        this.setCamera(false);
        this.show('list');
        const friends = this.order().filter((b) => !b.members);
        const bar = friends[1] ?? friends[0] ?? this.order()[0];
        const [, sy] = this.pointOn(bar.head, 0.5, 0.5);
        this.movePtr(0.8, sy, false);
        if (!(await pause(420))) return;
        this.movePtr(0.78, sy, true);
        if (!(await pause(180))) return;
        this.openSwipeOn(bar);
        this.movePtr(0.26, sy, true);
        if (!(await pause(550))) return;
        this.movePtr(0.3, sy + 0.02, false);
        if (!(await pause(1650))) return;
        this.closeSwipe(bar);
        if (!(await pause(450))) return;
      } else if (topic === 'send-photo') {
        this.setCamera(false);
        this.show('list');
        this.setGesture('swipe');
        if (!(await pause(1100))) return;
        this.setGesture('none');
        this.setCamera(true);
        const bar = this.order()[1] ?? this.order()[0];
        const [px, py] = this.pointOn(bar.head, 0.5, 0.5);
        this.movePtr(px + 0.04, py + 0.03, false);
        if (!(await pause(500))) return;
        this.movePtr(px, py, true, true);
        this.sendMedia(bar, '📷', false);
        if (!(await pause(2300))) return;
      } else if (topic === 'undo-photo') {
        this.show('list');
        this.setCamera(true);
        const bar = this.order()[1] ?? this.order()[0];
        const [px, py] = this.pointOn(bar.head, 0.5, 0.5);
        this.movePtr(px, py, true, true);
        this.sendMedia(bar, '📷', false);
        if (!(await pause(280))) return;
        const ringEl = bar.head.querySelector('.ring');
        const [rx, ry] = this.pointOn(ringEl, 0.5, 0.5);
        this.movePtr(rx + 0.08, ry + 0.02, false);
        if (!(await pause(620))) return;
        this.movePtr(rx, ry, true, true);
        this.cancelMediaSend(bar);
        if (!(await pause(1400))) return;
      } else if (topic === 'send-video') {
        this.show('list');
        this.setCamera(true);
        const bar = this.order()[0];
        const [vx, vy] = this.pointOn(bar.head, 0.5, 0.5);
        this.movePtr(vx + 0.04, vy + 0.03, false);
        if (!(await pause(400))) return;
        this.movePtr(vx, vy, true, true);
        bar.li.style.setProperty('--rec-dur', '1.7s');
        bar.li.classList.remove('recording');
        void bar.li.offsetWidth;
        bar.li.classList.add('recording');
        bar.sentWords = '● 0:01';
        this.render(bar, '');
        if (!(await pause(750))) return;
        bar.sentWords = '● 0:02';
        this.render(bar, '');
        if (!(await pause(750))) return;
        bar.li.classList.remove('recording');
        this.movePtr(vx + 0.04, vy + 0.03, false);
        this.sendMedia(bar, '🎥', false);
        if (!(await pause(1600))) return;
      } else if (topic === 'zoom-video') {
        this.show('list');
        this.setCamera(true);
        const bar = this.order()[2] ?? this.order()[1];
        const [, zy] = this.pointOn(bar.head, 0.76, 0.5);
        const topY = Math.max(0.12, zy - 0.2);
        this.showRail(0.76, topY, zy - topY);
        this.movePtr(0.76, zy, true, true);
        bar.li.style.setProperty('--rec-dur', '2.5s');
        bar.li.classList.remove('recording');
        void bar.li.offsetWidth;
        bar.li.classList.add('recording');
        bar.sentWords = '● 0:01';
        this.render(bar, '');
        if (!(await pause(450))) return;
        this.movePtr(0.76, topY, true);
        this.setContinuousZoom(2.4);
        bar.sentWords = '● 0:03';
        this.render(bar, '');
        if (!(await pause(1250))) return;
        this.movePtr(0.76, zy, true);
        this.setContinuousZoom(1.0);
        bar.sentWords = '● 0:04';
        this.render(bar, '');
        if (!(await pause(550))) return;
        bar.li.classList.remove('recording');
        this.setZoom(1);
        this.root.querySelector('.dp-rail')?.classList.remove('on');
        bar.sentWords = '';
        this.render(bar, '');
        if (!(await pause(500))) return;
      } else if (topic === 'hold-zoom') {
        this.setCamera(false);
        this.show('photo-view');
        const pv = this.root.querySelector<HTMLElement>('.s-photo-view');
        const img = pv?.querySelector<HTMLElement>('.pv-img');
        this.showRail(0.74, 0.34, 0.24);
        this.movePtr(0.74, 0.35, true, true);
        if (!(await pause(450))) return;
        this.movePtr(0.74, 0.56, true);
        img?.style.setProperty('--pv-zoom', '1.85');
        if (!(await pause(1350))) return;
        this.movePtr(0.74, 0.35, false);
        img?.style.removeProperty('--pv-zoom');
        if (!(await pause(900))) return;
      } else if (topic === 'share-many') {
        this.show('list');
        this.setCamera(true);
        this.pickPhoto('/img/security/photos.webp');
        const top3 = this.order().slice(0, 3);
        for (let i = 0; i < top3.length; i++) {
          const [tx, ty] = this.pointOn(top3[i].head, 0.54, 0.5);
          this.movePtr(tx, ty, true, true);
          this.sendMedia(top3[i], '📷', false, true);
          if (!(await pause(550))) return;
        }
        if (!(await pause(1400))) return;
      } else if (topic === 'widgets-lock') {
        this.setCamera(false);
        this.show('widgets');
        const miaBtn = this.root.querySelectorAll<HTMLButtonElement>('.ywc-b')[1];
        const [wx, wy] = this.pointOn(miaBtn, 0.5, 0.5);
        this.movePtr(wx + 0.04, wy + 0.03, false);
        if (!(await pause(450))) return;
        this.movePtr(wx, wy, true, true);
        if (miaBtn) miaBtn.textContent = 'Sent Yo!';
        if (!(await pause(1400))) return;
        if (miaBtn) miaBtn.textContent = 'MIA';
        if (!(await pause(500))) return;
      } else if (topic === 'ifttt' || topic === 'yogpt' || topic === 'all-services' || topic.startsWith('svc:')) {
        this.setCamera(false);
        this.show('list');
        const rawName = topic.startsWith('svc:')
          ? topic.slice(4)
          : topic === 'ifttt'
            ? 'IFTTT'
            : topic === 'yogpt'
              ? 'YoGPT'
              : 'PING';
        const hash = [...rawName].reduce((a, c) => a + c.charCodeAt(0), 0);
        const bar = this.ensureTempBar(rawName, hash % ROWS.length);
        if (reduced()) return;
        const [sx, sy] = this.pointOn(bar.head, 0.5, 0.5);
        this.movePtr(sx + 0.04, sy + 0.03, false);
        if (!(await pause(450))) return;
        this.movePtr(sx, sy, true, true);
        bar.sentWords = 'yo';
        bar.shown = 1;
        this.render(bar);
        if (!(await pause(850))) return;
        if (rawName.toUpperCase() !== 'IFTTT') {
          bar.sentWords = '';
          bar.got = 1;
          bar.arrivalAt = ++this.sequence;
          this.render(bar, 'knock');
        }
        if (!(await pause(1500))) return;
        this.bars.delete(bar.li);
        bar.li.remove();
      } else {
        return;
      }
    }
  }
}

const phones = new WeakMap<HTMLElement, YoPhone>();

export function initYoPhones() {
  document.querySelectorAll<HTMLElement>('[data-yo-phone]').forEach((el) => {
    if (!phones.has(el)) phones.set(el, new YoPhone(el));
  });
}

export function getYoPhone(el: Element | null): YoPhone | undefined {
  const root = el?.closest<HTMLElement>('[data-yo-phone]') ?? (el as HTMLElement | null)?.querySelector<HTMLElement>('[data-yo-phone]');
  if (!root) return undefined;
  if (!phones.has(root)) phones.set(root, new YoPhone(root));
  return phones.get(root);
}
