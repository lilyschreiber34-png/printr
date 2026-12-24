'use client';

// The shopping cart, kept in the browser. Nothing is trusted from it at
// checkout: the server looks every item up again and prices it itself.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { X } from 'lucide-react';
import Link from 'next/link';

export interface CartItem {
  productId: string;
  slug: string;
  name: string;
  category: 'fun' | 'part';
  /** What the buyer chose, exactly as the product page validated it. */
  options: Record<string, unknown>;
  /** Shown in the cart; replaced by the server's price at checkout. */
  unitCents: number;
  /** A few words for the line in the cart: "PETG · Orange · 120%". */
  summary: string;
  quantity: number;
}

interface CartValue {
  items: CartItem[];
  /** False until the saved cart has been read, so a page can wait instead of showing "empty". */
  ready: boolean;
  count: number;
  add: (item: Omit<CartItem, 'quantity'>, quantity?: number) => void;
  setQuantity: (key: string, quantity: number) => void;
  remove: (key: string) => void;
  clear: () => void;
  open: boolean;
  setOpen: (open: boolean) => void;
}

const CartContext = createContext<CartValue | null>(null);
const STORAGE_KEY = 'printr-cart';
/** Said out loud whenever this tab writes the cart, so the page shows the change at once. */
const WRITTEN = 'printr-cart-written';

/** Two lines are the same item when they are the same product with the same choices. */
export function cartKey(item: Pick<CartItem, 'productId' | 'options'>): string {
  return `${item.productId}:${JSON.stringify(item.options, Object.keys(item.options).sort())}`;
}

/** What the page shows of the cart. Until the saved one has been read it is what the server drew: nothing. */
interface CartState {
  items: CartItem[];
  ready: boolean;
}
const NOT_READ_YET: CartState = { items: [], ready: false };

/** The cart as this tab last saw it. Nothing until it is first read. */
let held: CartItem[] | null = null;
let lastState: CartState = NOT_READ_YET;

/** The saved lines worth showing. Anything else in the saved cart is dropped. */
function parse(raw: string | null): CartItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.productId === 'string' && typeof x.slug === 'string' && x.options && typeof x.options === 'object')
      .map((x) => ({ ...(x as CartItem), quantity: Math.min(20, Math.max(1, Math.floor(Number(x.quantity) || 1))) }));
  } catch {
    return [];
  }
}

/** The cart as it stands: read from the browser's storage once, then kept as it changes. */
function current(): CartItem[] {
  if (held) return held;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    /* private mode or storage turned off: the cart lasts as long as the tab */
  }
  held = parse(raw);
  return held;
}

function getSnapshot(): CartState {
  const items = current();
  // The same value goes back until the cart changes: React asks more than once per draw.
  if (lastState.items !== items) lastState = { items, ready: true };
  return lastState;
}

const getServerSnapshot = (): CartState => NOT_READ_YET;

/** Told when the saved cart changes: from here, or from another tab. */
function subscribe(told: () => void): () => void {
  const elsewhere = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    held = null;
    told();
  };
  const here = () => told();
  window.addEventListener('storage', elsewhere);
  window.addEventListener(WRITTEN, here);
  return () => {
    window.removeEventListener('storage', elsewhere);
    window.removeEventListener(WRITTEN, here);
  };
}

function save(items: CartItem[]): void {
  held = items;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* private mode or full storage: the cart just won't be remembered */
  }
  window.dispatchEvent(new Event(WRITTEN));
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { items, ready } = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [open, setOpen] = useState(false);

  const change = useCallback((how: (list: CartItem[]) => CartItem[]) => save(how(current())), []);

  const add = useCallback(
    (item: Omit<CartItem, 'quantity'>, quantity = 1) => {
      const key = cartKey(item);
      change((list) => {
        if (list.some((x) => cartKey(x) === key)) {
          return list.map((x) => (cartKey(x) === key ? { ...x, quantity: Math.min(20, x.quantity + quantity) } : x));
        }
        return [...list, { ...item, quantity }];
      });
    },
    [change],
  );

  const setQuantity = useCallback(
    (key: string, quantity: number) => change((list) => (quantity <= 0 ? list.filter((x) => cartKey(x) !== key) : list.map((x) => (cartKey(x) === key ? { ...x, quantity: Math.min(20, quantity) } : x)))),
    [change],
  );

  const remove = useCallback((key: string) => change((list) => list.filter((x) => cartKey(x) !== key)), [change]);
  const clear = useCallback(() => change(() => []), [change]);

  const value = useMemo<CartValue>(
    () => ({ items, ready, count: items.reduce((s, x) => s + x.quantity, 0), add, setQuantity, remove, clear, open, setOpen }),
    [items, ready, add, setQuantity, remove, clear, open],
  );

  return (
    <CartContext.Provider value={value}>
      {children}
      <CartDrawer />
    </CartContext.Provider>
  );
}

export function useCart(): CartValue {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used inside CartProvider');
  return context;
}

function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

/** The button in the header: a basket with the number of things in it. */
export function CartButton() {
  const { count, setOpen } = useCart();
  return (
    <button type="button" onClick={() => setOpen(true)} aria-label={`Cart, ${count} ${count === 1 ? 'item' : 'items'}`} className="icon-btn relative">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
        <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
        <path d="M3 6h18" />
        <path d="M16 10a4 4 0 0 1-8 0" />
      </svg>
      {count > 0 && (
        <span className="tabular absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-iris-deep px-1 text-[11px] font-extrabold text-white ring-2 ring-bg" aria-hidden="true">
          {count}
        </span>
      )}
    </button>
  );
}

/** The slide-over list of what is in the cart. */
function CartDrawer() {
  const { items, open, setOpen, setQuantity, remove, clear } = useCart();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, setOpen]);

  const subtotal = items.reduce((s, x) => s + x.unitCents * x.quantity, 0);

  return (
    <>
      {/* The button opens a dialog: the backdrop closes it. */}
      {open && <div className="fixed inset-0 z-50 bg-carbon/55 backdrop-blur-sm" onClick={() => setOpen(false)} aria-hidden="true" />}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Your cart"
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-surface shadow-pop rise-in"
        >
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="text-xl font-extrabold text-ink">Your cart</h2>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close cart" className="icon-btn">
              <X className="h-5 w-5" />
            </button>
          </div>
          {items.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
              <p className="text-lg font-extrabold text-ink">Nothing in the cart yet</p>
              <p className="mt-1 text-sm text-muted">Browse the shop, or describe the part you need and we will model it for you.</p>
              <Link href="/shop" onClick={() => setOpen(false)} className="mt-5 inline-flex h-12 items-center rounded-xl bg-brand px-5 font-bold text-on-brand no-underline">
                Browse the shop
              </Link>
            </div>
          ) : (
            <>
              <ul className="flex-1 overflow-y-auto px-5 py-4">
                {items.map((item) => {
                  const key = cartKey(item);
                  return (
                    <li key={key} className="flex gap-3 border-b border-line py-4 last:border-0">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-xl" aria-hidden="true">
                        {item.category === 'fun' ? '✦' : '⬡'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link href={`/shop/${item.slug}`} onClick={() => setOpen(false)} className="block truncate font-extrabold text-ink no-underline">
                          {item.name}
                        </Link>
                        <p className="truncate text-xs text-muted">{item.summary}</p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <div className="flex items-center rounded-lg border border-line-strong" role="group" aria-label="Quantity">
                            <button type="button" onClick={() => setQuantity(key, item.quantity - 1)} aria-label="One fewer" className="h-9 w-9 cursor-pointer font-extrabold text-ink-soft hover:text-ink">
                              −
                            </button>
                            <span className="tabular w-6 text-center text-sm font-bold text-ink">{item.quantity}</span>
                            <button type="button" onClick={() => setQuantity(key, item.quantity + 1)} aria-label="One more" className="h-9 w-9 cursor-pointer font-extrabold text-ink-soft hover:text-ink">
                              +
                            </button>
                          </div>
                          <span className="tabular font-extrabold text-ink">{money(item.unitCents * item.quantity)}</span>
                        </div>
                      </div>
                      <button type="button" onClick={() => remove(key)} aria-label={`Remove ${item.name}`} className="icon-btn h-9 w-9 self-start text-muted hover:text-danger">
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="space-y-3 border-t border-line bg-surface-2 px-5 py-4">
                <div className="flex items-baseline justify-between">
                  <span className="font-bold text-ink-soft">Estimate</span>
                  <span className="tabular text-xl font-extrabold text-ink">{money(subtotal)}</span>
                </div>
                <p className="text-xs text-muted">Shipping is added at checkout. The price of a made-to-measure part is confirmed before you pay.</p>
                <Link href="/checkout" onClick={() => setOpen(false)} className="flex h-12 items-center justify-center rounded-xl bg-brand font-bold text-on-brand no-underline">
                  Go to checkout
                </Link>
                <button type="button" onClick={clear} className="w-full cursor-pointer text-center text-sm font-bold text-muted hover:text-danger">
                  Empty the cart
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
