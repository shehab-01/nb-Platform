"use client";

import { FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import "./story.css";
import { OrderSuccess, bengaliNumber } from "@/components/storefront/order-success";
import { ProductPicture } from "@/components/storefront/product-picture";
import { isValidAddress } from "@/lib/address";
import { ApiError } from "@/lib/http";
import { onLastOrderChange, readLastOrder, rememberOrder, type LastOrder } from "@/lib/last-order";
import { cleanPhoneInput, toBdMobile } from "@/lib/phone";
import { trackedItem } from "@/lib/products";
import { createOrder } from "@/lib/storefront-api";
import {
  normalisePhone,
  trackAddToCart,
  trackBeginCheckout,
  trackPurchase,
  trackViewItem,
} from "@/lib/tracking";
import { useOrderDraft } from "@/lib/use-order-draft";
import { STORY_HIDE, SWITCH_OFF } from "@/templates/catalog";
import { cooldownMessageBn } from "@/templates/cooldown";
import { BlendArt, HarvestArt } from "@/templates/story/art";
import { Arrow, Asterisk } from "@/templates/story/icons";
import { StoryLogo } from "@/templates/story/logo";
import type { StorefrontProps } from "@/templates/types";

/** The API takes 1–50 of a line (schemas.OrderCreate.quantity). */
const MAX_QUANTITY = 50;

/** The feature cards' marks and looks, in the order the texts number them.
 * The asterisk and arrow are drawn (icons.tsx): phones turn the characters
 * into emoji. */
const TILES: { mark: ReactNode; look: string }[] = [
  { mark: <Asterisk />, look: "big" },
  { mark: "◇", look: "" },
  { mark: "◎", look: "" },
  { mark: "≈", look: "dark" },
  { mark: <Arrow />, look: "" },
];

const FAQS = [1, 2, 3, 4, 5];

/** "৳ ১,৯৯০", as the design writes prices. */
function taka(amount: number): string {
  return `৳ ${bengaliNumber(amount)}`;
}

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** An in-page link that glides rather than jumps (the page cannot set
 * scroll-behavior on <html>, which every template shares). */
function Jump({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a
      href={`#${to}`}
      onClick={(e) => {
        e.preventDefault();
        scrollToId(to);
      }}
    >
      {children}
    </a>
  );
}

type SubmitError = "cooldown" | "throttled" | "failed" | "phone" | "address";

/**
 * Bazar Story. A long, light page that tells the product's story before it
 * asks for the order: hero, a strip of highlights, feature cards, three
 * animated steps from source to jar, then the order card and form, and the
 * questions. Every line of copy is `store.options` (catalog STORY_TEXTS); a
 * line the store set to "-" is left off.
 *
 * Selling works as on Bazar Classic: the picked size's id and the quantity
 * go with the order and the API prices them; the page never says what
 * anything costs. A size picker shows only when the product has several.
 */
export function Storefront({ listing, store }: StorefrontProps) {
  const { variants } = listing;
  const { options, content, contentSrcset } = store;
  /** The store's line for `key`, or "" when it asked for none. */
  const t = (key: string) => {
    const value = (options[key] ?? "").trim();
    return value === STORY_HIDE ? "" : value;
  };

  const [index, setIndex] = useState(() => Math.max(0, variants.findIndex((v) => v.isDefault)));
  const variant = variants[index] ?? variants[0];
  const [quantity, setQuantity] = useState(() => Math.max(1, variant.defaultQuantity));
  const total = variant.unitPrice * quantity;

  const [lastOrder, setLastOrder] = useState<LastOrder | null>(null);
  const [fresh, setFresh] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [phoneValue, setPhoneValue] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const checkoutStarted = useRef(false);
  // Keeps a half-filled form as a lead even if this visitor never orders.
  const draft = useOrderDraft(formRef);

  const items = useMemo(() => [{ ...trackedItem(variant), quantity }], [variant, quantity]);

  // view_item: once per catalogue id, on load and when another size is
  // picked; a quantity change fires nothing.
  const viewedSku = useRef<string | null>(null);
  useEffect(() => {
    if (viewedSku.current === variant.sku) return;
    viewedSku.current = variant.sku;
    trackViewItem(items);
  }, [variant.sku, items]);

  // Back after ordering: the confirmation, not a form that would only
  // refuse the same number. Also follows another tab that just ordered.
  useEffect(() => {
    setLastOrder(readLastOrder());
    return onLastOrderChange((order) => {
      setLastOrder(order);
      setFresh(false);
    });
  }, []);

  function pick(i: number) {
    setIndex(i);
    setQuantity(Math.max(1, variants[i].defaultQuantity));
  }

  function goOrder() {
    trackAddToCart(items);
    scrollToId("order");
  }

  function handleFormFocus() {
    if (checkoutStarted.current) return;
    checkoutStarted.current = true;
    trackBeginCheckout(items);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const form = new FormData(event.currentTarget);
    const customerName = String(form.get("name") ?? "").trim();
    const address = String(form.get("address") ?? "").trim();
    // The courier only takes 01XXXXXXXXX: checked here, sent in that form.
    const phone = toBdMobile(String(form.get("phone") ?? ""));
    if (!phone) {
      setSubmitError("phone");
      event.currentTarget.phone?.focus?.();
      return;
    }
    if (!isValidAddress(address)) {
      setSubmitError("address");
      event.currentTarget.address?.focus?.();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const order = await createOrder({
        customerName,
        phone,
        address,
        quantity,
        variantId: variant.id,
        draftKey: draft.getDraftKey(),
      });
      draft.stop();
      const placed: LastOrder = { orderNo: order.orderNo, name: customerName, phone, address, at: Date.now() };
      rememberOrder(placed);
      setLastOrder(placed);
      setFresh(true);
      scrollToId("order");
      trackPurchase({
        items,
        transactionId: order.orderNo,
        user: {
          first_name: customerName.split(/\s+/)[0] ?? "",
          phone: normalisePhone(phone),
          street: address,
          country: "BD",
        },
      });
    } catch (err) {
      // 409: ordered within the store's cooldown; 429: too many attempts.
      const status = err instanceof ApiError ? err.status : 0;
      setSubmitError(
        status === 409
          ? "cooldown"
          : status === 429
            ? "throttled"
            : status === 422
              ? err instanceof ApiError && /address/i.test(err.message)
                ? "address"
                : "phone"
              : "failed",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const productSrc = content.story_product;
  const productSrcSet = contentSrcset.story_product;
  // The order card shows the picked size's own photo when it has one, so
  // two sizes do not look the same there; the store's picture otherwise.
  const cardSrc = variant.imageUrl ?? productSrc;
  const cardSrcSet = variant.imageUrl ? variant.imageSrcset : productSrcSet;

  const strip = [t("strip_1"), t("strip_2"), t("strip_3")].filter(Boolean);
  const faqs = FAQS.map((n) => ({ n, q: t(`faq_${n}_q`), a: t(`faq_${n}_a`) })).filter((f) => f.q);
  const priceNote = t("price_note");
  const footer = t("footer_text") || `© ${store.name} · ${listing.title}`;
  // Section 01 may be switched off (catalog STORY_SWITCHES); the sections
  // after it then number from ০১ rather than skip it.
  const showFeatures = options.show_features !== SWITCH_OFF;
  const no = (n: number) => `০${bengaliNumber(showFeatures ? n : n - 1)}`;

  return (
    <div className="nb-st">
      <header>
        <nav>
          <Jump to="home">
            <StoryLogo src={content.logo} alt={store.name} />
          </Jump>
          <div className="links">
            {showFeatures && <Jump to="about">বিশেষত্ব</Jump>}
            <Jump to="source">উৎসের গল্প</Jump>
            <Jump to="source">প্রস্তুত প্রণালী</Jump>
            {faqs.length > 0 && <Jump to="faq">সাধারণ প্রশ্ন</Jump>}
          </div>
          <button type="button" className="btn" onClick={goOrder}>
            অর্ডার করুন <Arrow />
          </button>
        </nav>
      </header>

      <main>
        <section className="hero reveal" id="home">
          <div className="hero-copy">
            {t("hero_kicker") && (
              <span className="eyebrow">
                <i className="dot" /> {t("hero_kicker")}
              </span>
            )}
            <h1>
              {t("hero_line1")}
              {t("hero_line2") && (
                <>
                  <br />
                  {t("hero_line2")}
                </>
              )}
              {t("hero_accent") && (
                <>
                  <br />
                  <em>{t("hero_accent")}</em>
                </>
              )}
            </h1>
            {t("hero_intro") && <p>{t("hero_intro")}</p>}
          </div>
          <div className="hero-photo">
            <ProductPicture
              src={productSrc}
              srcSet={productSrcSet}
              alt={listing.title}
              width={1080}
              height={1080}
              sizes="(max-width: 760px) 50vw, 560px"
              priority
            />
          </div>
          <div className="hero-action">
            <button type="button" className="btn" onClick={goOrder}>
              এখনই অর্ডার করুন <Arrow />
            </button>
            <Jump to="source">উৎসের গল্প ↓</Jump>
          </div>
        </section>

        {strip.length > 0 && (
          <div className="strip">
            {strip.map((s, i) => (
              <span key={i}>
                <Asterisk /> {s}
              </span>
            ))}
          </div>
        )}

        {showFeatures && (
          <section id="about">
            <div className="center">
              <span className="eyebrow">০১ — বিশেষত্ব</span>
              <h2>{t("features_title")}</h2>
              {t("features_intro") && <p>{t("features_intro")}</p>}
            </div>
            <div className="bento">
              {TILES.map(({ mark, look }, i) => (
                <article key={i} className={`tile ${look}`}>
                  <div className="symbol" aria-hidden="true">
                    {mark}
                  </div>
                  <div>
                    <h3>{t(`tile_${i + 1}_title`)}</h3>
                    {t(`tile_${i + 1}_text`) && <p>{t(`tile_${i + 1}_text`)}</p>}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        <section id="source">
          <div className="eyebrow">{no(2)} — উৎস থেকে প্রস্তুতি</div>
          <h2 className="narrow">{t("story_title")}</h2>
          {t("story_intro") && <p>{t("story_intro")}</p>}
          <div className="journey6">
            <article className="stage6 first">
              <div className="art6">
                <HarvestArt />
              </div>
              <StepText n={1} t={t} />
            </article>
            <div className="link6" aria-hidden="true">
              <i />↓
            </div>
            <article className="stage6">
              <div className="art6">
                <BlendArt />
              </div>
              <StepText n={2} t={t} />
            </article>
            <div className="link6" aria-hidden="true">
              <i />↓
            </div>
            <article className="stage6 final6">
              <div className="art6 product6">
                <ProductPicture
                  src={productSrc}
                  srcSet={productSrcSet}
                  alt={listing.title}
                  width={1080}
                  height={1080}
                  sizes="(max-width: 600px) 260px, 370px"
                />
              </div>
              <StepText n={3} t={t}>
                <button type="button" className="btn" onClick={goOrder}>
                  অর্ডার করুন <Arrow />
                </button>
              </StepText>
            </article>
          </div>
          {t("story_note") && <p className="note6">{t("story_note")}</p>}
        </section>

        <section id="order">
          <div className="center">
            <span className="eyebrow">{no(4)} — অর্ডার</span>
            <h2>{t("order_title")}</h2>
            {t("order_intro") && <p>{t("order_intro")}</p>}
          </div>
          <div className="checkout">
            <div className="panel">
              <div className="mini">
                <ProductPicture
                  key={cardSrc}
                  src={cardSrc}
                  srcSet={cardSrcSet}
                  alt=""
                  width={variant.imageUrl ? (variant.imageWidth ?? 1080) : 1080}
                  height={variant.imageUrl ? (variant.imageHeight ?? 1080) : 1080}
                  sizes="115px"
                />
                <div>
                  <h3>{variant.title}</h3>
                  <div className="price">{taka(variant.unitPrice)}</div>
                  {priceNote && <span className="muted">{priceNote}</span>}
                </div>
              </div>

              {variants.length > 1 && (
                <div className="sizes" role="radiogroup" aria-label="সাইজ">
                  {variants.map((v, i) => (
                    <button
                      key={i}
                      type="button"
                      role="radio"
                      aria-checked={i === index}
                      className="size"
                      onClick={() => pick(i)}
                    >
                      <span>{v.label || v.title}</span>
                      <small>{taka(v.unitPrice)}</small>
                    </button>
                  ))}
                </div>
              )}

              <div className="qty">
                <span>পরিমাণ</span>
                <div className="counter">
                  <button
                    type="button"
                    aria-label="পরিমাণ কমান"
                    disabled={quantity <= 1 || lastOrder !== null}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  >
                    −
                  </button>
                  <b aria-live="polite">{bengaliNumber(quantity)}</b>
                  <button
                    type="button"
                    aria-label="পরিমাণ বাড়ান"
                    disabled={quantity >= MAX_QUANTITY || lastOrder !== null}
                    onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))}
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="total">
                <span>পণ্যের মোট মূল্য</span>
                <span>{taka(total)}</span>
              </div>
              {t("delivery_note") && <p className="muted">{t("delivery_note")}</p>}
            </div>

            <div className="panel">
              {lastOrder ? (
                <OrderSuccess
                  order={lastOrder}
                  // The card counts what this order carried, the quantity
                  // picked here rather than the size's default.
                  product={{ ...variant, defaultQuantity: quantity }}
                  fresh={fresh}
                />
              ) : (
                <form
                  ref={formRef}
                  onSubmit={handleSubmit}
                  onFocusCapture={handleFormFocus}
                  onInput={draft.onFormInput}
                  onBlurCapture={draft.onFieldBlur}
                >
                  <h3>ডেলিভারির তথ্য</h3>
                  <label htmlFor="st-name">আপনার নাম</label>
                  <input
                    id="st-name"
                    name="name"
                    required
                    maxLength={120}
                    autoComplete="name"
                    placeholder="সম্পূর্ণ নাম"
                  />
                  <label htmlFor="st-phone">মোবাইল নম্বর</label>
                  <input
                    id="st-phone"
                    name="phone"
                    type="tel"
                    inputMode="numeric"
                    required
                    maxLength={14}
                    autoComplete="tel"
                    placeholder="০১XXXXXXXXX"
                    value={phoneValue}
                    onChange={(e) => {
                      setPhoneValue(cleanPhoneInput(e.target.value));
                      if (submitError === "phone") setSubmitError(null);
                    }}
                    aria-invalid={submitError === "phone" || undefined}
                  />
                  <label htmlFor="st-address">সম্পূর্ণ ঠিকানা</label>
                  <textarea
                    id="st-address"
                    name="address"
                    required
                    rows={3}
                    minLength={4}
                    maxLength={1000}
                    autoComplete="street-address"
                    placeholder="বাসা, এলাকা, থানা ও জেলা"
                    onChange={() => {
                      if (submitError === "address") setSubmitError(null);
                    }}
                    aria-invalid={submitError === "address" || undefined}
                  />
                  <button type="submit" className="btn" disabled={submitting}>
                    {submitting ? (
                      "অর্ডার পাঠানো হচ্ছে…"
                    ) : (
                      <>
                        অর্ডার নিশ্চিত করুন <Arrow />
                      </>
                    )}
                  </button>
                  <div className="notice" role="status" data-error={submitError !== null || undefined}>
                    {submitError === null
                      ? "আমাদের একজন প্রতিনিধি ফোন করে অর্ডারটি কনফার্ম করবেন।"
                      : errorText(submitError, store.orderCooldownHours)}
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>

        {faqs.length > 0 && (
          <section id="faq">
            <div className="center">
              <span className="eyebrow">{no(5)} — জানতে চাই</span>
              <h2>{t("faq_title")}</h2>
            </div>
            {faqs.map((f) => (
              <details key={f.n}>
                <summary>{f.q}</summary>
                {f.a && <p>{f.a}</p>}
              </details>
            ))}
          </section>
        )}
      </main>

      <footer>{footer}</footer>

      <div className="sticky-buy">
        <div>
          {priceNote && <small>{priceNote}</small>}
          <b>{taka(variant.unitPrice)}</b>
        </div>
        <button type="button" className="btn" onClick={goOrder}>
          অর্ডার করুন <Arrow />
        </button>
      </div>
    </div>
  );
}

/** A story step's label, title and line, and anything after them. */
function StepText({
  n,
  t,
  children,
}: {
  n: number;
  t: (key: string) => string;
  children?: ReactNode;
}) {
  return (
    <div className="steptext6">
      {t(`step_${n}_label`) && <span>{t(`step_${n}_label`)}</span>}
      <h3>{t(`step_${n}_title`)}</h3>
      {t(`step_${n}_text`) && <p>{t(`step_${n}_text`)}</p>}
      {children}
    </div>
  );
}

function errorText(error: SubmitError, cooldownHours: number): string {
  switch (error) {
    case "phone":
      return "সঠিক মোবাইল নাম্বার দিন — ১১ ডিজিট, 01 দিয়ে শুরু (যেমন 01712345678)।";
    case "address":
      return "সম্পূর্ণ ঠিকানা লিখুন — বাসা/রোড, এলাকা, জেলা (শুধু সংখ্যা নয়)।";
    case "cooldown":
      return cooldownMessageBn(cooldownHours);
    case "throttled":
      return "একসাথে অনেকবার চেষ্টা করা হয়েছে। অনুগ্রহ করে কয়েক মিনিট পর আবার চেষ্টা করুন।";
    case "failed":
      return "দুঃখিত, অর্ডারটি জমা দেওয়া যায়নি। একটু পরে আবার চেষ্টা করুন।";
  }
}
