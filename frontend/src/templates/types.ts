// The contract every storefront template fulfils. A template is a folder
// under src/templates/<name>/ exporting one TemplateModule; the registry in
// ./index.ts is the only place that knows the names. Templates get typed
// props and import only storefront-safe modules (lib/storefront-api,
// lib/tracking, lib/products) — never lib/api (the admin client).

import type { ReactNode } from "react";

import type { StorefrontListing } from "@/lib/products";

/** What a template may know about the store it renders. No secrets. */
export type StorePublicConfig = {
  slug: string;
  name: string;
  currency: string;
  /** CSS custom properties derived from the store's theme; the template
   * decides which of its own variables they feed. */
  themeVars: Record<string, string>;
  /** Picture URLs by field key, the store's own or the template default,
   * resolved for this template (templates/catalog.resolveContent). Every key
   * the template declares is present. */
  content: Record<string, string>;
  /** srcset per content key for the store's own uploads (their resized WebP
   * copies); absent for template defaults, which next/image resizes. */
  contentSrcset: Record<string, string>;
  /** Text, colours and switches by field key, the store's own or the
   * template default (templates/catalog.resolveOptions). Colours are always
   * "#rrggbb", switches "on" or "off". Every key the template declares is
   * present. */
  options: Record<string, string>;
  /** How long a number that has ordered is refused another order; 0 means
   * for good (templates/cooldown.ts words the refusal). */
  orderCooldownHours: number;
};

export type StorefrontProps = {
  store: StorePublicConfig;
  listing: StorefrontListing;
};

export type ClosedProps = {
  store: StorePublicConfig;
};

export type TemplateModule = {
  /** The selling page: the live product with its variants and the form. */
  Storefront: (props: StorefrontProps) => ReactNode;
  /** The store with nothing live. */
  Closed: (props: ClosedProps) => ReactNode;
};
