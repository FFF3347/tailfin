import { useState } from 'react';
import { FLEET } from '@/config/fleet.catalog';
import { START_ALTITUDE_M } from '@/navigation/france-launch';
import { useUi } from '@/i18n/LanguageProvider';
import {
  AIRCRAFT_ORDER,
  DeparturePanel,
  MirageSilhouette,
  QUALITY_OPTIONS,
  useDepartureState,
  WEATHER_OPTIONS,
  type LaunchSelection,
} from './menu/DeparturePanel';
import { InFlightOnlyPanel, UnifiedMenu, type MenuPage } from './menu/UnifiedMenu';
import './hub.css';
import './menu/menu.css';
import './menu/panels.css';
import './launch-screen.css';

export type { LaunchSelection };

/**
 * Preflight face of the unified menu: same shell, tabs, header and footer
 * as in flight. Départ, Appareils, Météo et Graphismes already work here;
 * Atlas, Vol, Audio and Album need a live flight and say so in place.
 */
export function LaunchScreen({
  onLaunch,
}: {
  readonly onLaunch: (selection: LaunchSelection) => void;
}) {
  const { t } = useUi();
  const translate = t as unknown as (key: string, options?: { defaultValue: string }) => string;
  const [page, setPage] = useState<MenuPage>('depart');
  const departure = useDepartureState();
  const confirm = () => {
    const selection = departure.selection();
    if (selection) onLaunch(selection);
  };
  const backToDeparture = () => setPage('depart');

  const panel = (current: MenuPage) => {
    switch (current) {
      case 'depart':
        return <DeparturePanel state={departure} context="preflight" />;
      case 'hangar':
        return (
          <section className="tf-preflight-panel" aria-label={t('tabs.hangar')}>
            <p className="tf-eyebrow">APPAREILS · AVANT DÉCOLLAGE</p>
            <h2>Choisissez votre avion</h2>
            <p className="tf-note">
              Le Mirage 2000 est proposé en premier. Les livrées et l’aperçu 3D du hangar restent
              accessibles en vol, dans cette même section.
            </p>
            <div className="tf-option-grid">
              {AIRCRAFT_ORDER.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={'tf-option-card' + (departure.aircraft === id ? ' is-selected' : '')}
                  aria-pressed={departure.aircraft === id}
                  onClick={() => departure.setAircraft(id)}
                >
                  {id === 'mirage-2000' ? (
                    <MirageSilhouette />
                  ) : (
                    <span className="tf-launch-aircraft-badge" aria-hidden="true">
                      {FLEET[id].tag}
                    </span>
                  )}
                  <strong>
                    {FLEET[id].manufacturer} {FLEET[id].model}
                  </strong>
                  <small>Envergure {FLEET[id].span.toLocaleString('fr-FR')} m</small>
                </button>
              ))}
            </div>
          </section>
        );
      case 'conditions':
        return (
          <section className="tf-preflight-panel" aria-label={t('tabs.conditions')}>
            <p className="tf-eyebrow">MÉTÉO ET HEURE · AVANT DÉCOLLAGE</p>
            <h2>Conditions du départ</h2>
            <div className="tf-option-grid">
              {WEATHER_OPTIONS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={'tf-option-card' + (departure.weather === value ? ' is-selected' : '')}
                  aria-pressed={departure.weather === value}
                  onClick={() => departure.setWeather(value)}
                >
                  <strong>{label}</strong>
                </button>
              ))}
            </div>
          </section>
        );
      case 'graphics':
        return (
          <section className="tf-preflight-panel" aria-label={t('tabs.graphics')}>
            <p className="tf-eyebrow">GRAPHISMES · AVANT DÉCOLLAGE</p>
            <h2>Qualité graphique</h2>
            <p className="tf-note">
              Sur iPhone, « Performance » est le réglage sûr et « Automatique » reste bornée à «
              Équilibrée » au maximum pour protéger la fluidité et la mémoire de l’onglet.
            </p>
            <div className="tf-option-grid">
              {QUALITY_OPTIONS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={'tf-option-card' + (departure.quality === value ? ' is-selected' : '')}
                  aria-pressed={departure.quality === value}
                  onClick={() => departure.setQuality(value)}
                >
                  <strong>{label}</strong>
                </button>
              ))}
            </div>
          </section>
        );
      case 'atlas':
        return (
          <InFlightOnlyPanel
            title={t('tabs.atlas')}
            description="L’atlas mondial, ses destinations et la recherche de lieux s’ouvrent une fois en vol, ici même. Avant le décollage, la section Départ couvre la France et l’outre-mer."
            onBackToDeparture={backToDeparture}
          />
        );
      case 'flight':
        return (
          <InFlightOnlyPanel
            title={t('tabs.flight')}
            description="Pilote automatique, vues, raccourcis et options de vol se règlent une fois en l’air, dans cette même section."
            onBackToDeparture={backToDeparture}
          />
        );
      case 'audio':
        return (
          <InFlightOnlyPanel
            title={t('tabs.audio')}
            description="Radio, volume et sons du cockpit se règlent une fois en vol, dans cette même section."
            onBackToDeparture={backToDeparture}
          />
        );
      case 'album':
        return (
          <InFlightOnlyPanel
            title={t('tabs.album')}
            description="Vos photos de vol apparaîtront ici, dans cette même section, dès le premier cliché en l’air."
            onBackToDeparture={backToDeparture}
          />
        );
    }
  };

  return (
    <main className="tf-ui tf-dialog tf-preflight-menu">
      <UnifiedMenu
        context="preflight"
        page={page}
        setPage={setPage}
        sessionTitle={departure.selected?.name ?? 'France · Outre-mer'}
        sessionDetail={
          FLEET[departure.aircraft].model +
          ' · départ à ' +
          START_ALTITUDE_M.toLocaleString('fr-FR') +
          ' m'
        }
        primaryLabel={translate('menu.takeoff', { defaultValue: 'Décoller' })}
        primaryDisabled={!departure.canConfirm}
        onPrimary={confirm}
      >
        {panel}
      </UnifiedMenu>
    </main>
  );
}
