import { Button } from '@ui-sdk/react/button';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs';
import {
  ArrowUpRight,
  CloudSun,
  Compass,
  Headphones,
  Heart,
  Images,
  Monitor,
  Plane,
  PlaneTakeoff,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useUi } from '@/i18n/LanguageProvider';
import { HOME_URL } from '@/platform/paths';
import { Attribution, Brand, Signature } from '../Controls';
import { LanguagePicker } from '../LanguagePicker';

/**
 * Optional support links, shown only in the menu footer (home / pause).
 * Fred's link first, then Felix Yang, the original author of Tailfin.
 */
export const SUPPORT_PAYPAL_URL =
  'https://www.paypal.com/qrcodes/managed/1e6bf19e-b7ea-45c5-89d6-62e0c1f92a93?utm_source=consweb_more';
export const ORIGINAL_AUTHOR_PAYPAL_URL = 'https://www.paypal.com/paypalme/felixyang75';

/**
 * The one and only Tailfin menu. The same shell, tab strip, header and
 * footer are shown before takeoff and in flight; only the contextual
 * state badge and the primary action change (Décoller / Reprendre le vol).
 * Every section exists in both contexts: sections that need a live flight
 * say so explicitly instead of disappearing.
 */
export const MENU_TABS = [
  ['depart', PlaneTakeoff],
  ['atlas', Compass],
  ['hangar', Plane],
  ['flight', SlidersHorizontal],
  ['conditions', CloudSun],
  ['audio', Headphones],
  ['graphics', Monitor],
  ['album', Images],
] as const;
export type MenuPage = (typeof MENU_TABS)[number][0];
export type MenuContext = 'preflight' | 'inflight';

export interface UnifiedMenuProps {
  readonly context: MenuContext;
  readonly page: MenuPage;
  readonly setPage: (page: MenuPage) => void;
  /** Current place, shown in the header in both contexts. */
  readonly sessionTitle: string;
  /** Aircraft / altitude / state detail under the place. */
  readonly sessionDetail: string;
  /** Décoller before takeoff, Reprendre le vol in flight. */
  readonly primaryLabel: string;
  readonly primaryDisabled?: boolean;
  readonly onPrimary: () => void;
  /** Extra header controls (storage, …), in flight only. */
  readonly headerExtra?: ReactNode;
  /** Extra footer controls (share, photograph, …), in flight only. */
  readonly footerExtra?: ReactNode;
  /** Panel renderer, called for the active page only. */
  readonly children: (page: MenuPage) => ReactNode;
}

export function UnifiedMenu({
  context,
  page,
  setPage,
  sessionTitle,
  sessionDetail,
  primaryLabel,
  primaryDisabled = false,
  onPrimary,
  headerExtra,
  footerExtra,
  children,
}: UnifiedMenuProps) {
  const { t } = useUi();
  const translate = t as unknown as (key: string, options?: { defaultValue: string }) => string;
  return (
    <Tabs
      className="tf-console"
      value={page}
      onValueChange={(next) => {
        const tab = MENU_TABS.find(([id]) => id === next);
        if (tab) setPage(tab[0]);
      }}
    >
      <header className="tf-menu-top">
        <Brand compact />
        <span className="tf-menu-state" data-context={context}>
          {context === 'preflight'
            ? translate('menu.preflight', { defaultValue: 'Avant décollage' })
            : translate('menu.inflight', { defaultValue: 'En vol' })}
        </span>
        <div className="tf-session">
          <span>{sessionTitle}</span>
          <small>{sessionDetail}</small>
        </div>
        {headerExtra}
        <LanguagePicker />
        <Button
          className="tf-resume"
          aria-label={primaryLabel}
          disabled={primaryDisabled}
          onClick={onPrimary}
        >
          <Play fill="currentColor" size={13} />
          <span>{primaryLabel}</span>
          {context === 'inflight' && <kbd>Esc</kbd>}
        </Button>
      </header>
      <TabsList className="tf-tabs tf-tab-strip" aria-label={t('menu.settings')}>
        {MENU_TABS.map(([id, Icon]) => (
          <TabsTab key={id} value={id} data-destination-tab={id} aria-label={t(`tabs.${id}`)}>
            <Icon size={17} />
            <span>{t(`tabs.${id}`)}</span>
            <span className="tf-compact-label">{t(`compact.${id}`)}</span>
          </TabsTab>
        ))}
      </TabsList>
      {MENU_TABS.map(([id]) => (
        <TabsPanel key={id} className="tf-main" value={id} tabIndex={-1}>
          {page === id && children(id)}
        </TabsPanel>
      ))}
      <footer className="tf-footer">
        <a
          href={HOME_URL}
          target="_blank"
          rel="noopener noreferrer"
          title={t('menu.site')}
          aria-label={t('menu.site')}
        >
          <Signature />
          Felix Yang <ArrowUpRight size={13} />
        </a>
        <Attribution />
        <span className="tf-support">
          <a
            className="tf-support-link"
            href={SUPPORT_PAYPAL_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Heart size={13} fill="currentColor" aria-hidden="true" />
            Soutenir via PayPal
          </a>
          <a
            className="tf-support-author"
            href={ORIGINAL_AUTHOR_PAYPAL_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Soutenir Felix Yang, auteur initial
          </a>
          <small>Facultatif. Le jeu reste gratuit.</small>
        </span>
        {footerExtra}
      </footer>
    </Tabs>
  );
}

/**
 * Honest placeholder for a section that only exists once airborne.
 * The tab stays visible before takeoff, with the same name and place,
 * so the menu never changes shape between departure and flight.
 */
export function InFlightOnlyPanel({
  title,
  description,
  onBackToDeparture,
}: {
  readonly title: string;
  readonly description: string;
  readonly onBackToDeparture: () => void;
}) {
  const { t } = useUi();
  const translate = t as unknown as (key: string, options?: { defaultValue: string }) => string;
  return (
    <section className="tf-empty tf-contextual-panel">
      <p className="tf-eyebrow">
        {translate('menu.inflightOnly', { defaultValue: 'Disponible en vol' })}
      </p>
      <h2>{title}</h2>
      <p className="tf-note">{description}</p>
      <Button className="tf-primary" onClick={onBackToDeparture}>
        {translate('tabs.depart', { defaultValue: 'Départ' })}
      </Button>
    </section>
  );
}
