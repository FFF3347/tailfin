import { APP_KEYS, keycap } from '@/config/flight-controls';
import { FLEET } from '@/config/fleet.catalog';
import { useUi } from '@/i18n/LanguageProvider';
import { FlybyDialog } from '../atlas/FlybyDialog';
import { describeFrame, type FlightFrame } from '@/navigation/flight-frame';
import { DeviceStorage } from './DeviceStorage';
import { useFlightContext } from '@engine/core/FlightContext';
import { Button } from '@ui-sdk/react/button';
import { Camera, Database, Share2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { preferences } from '@/platform/storage/preferences';
import { overflight } from '@/navigation/overflight';
import type { QualityStatus } from '@engine/core/flight-quality';
import type { RadioStatus } from '@/contracts';
import { Album } from '../album/Album';
import { AudioPanel } from './AudioPanel';
import { Destinations } from '../atlas/Destinations';
import { FlightOptions, Conditions, Graphics, type OptionProps } from './FlightOptions';
import { Hangar } from '../hangar/Hangar';
import { DeparturePanel, useDepartureState, type LaunchSelection } from './DeparturePanel';
import { MENU_TABS, UnifiedMenu, type MenuPage } from './UnifiedMenu';

export type Page = MenuPage;
interface MenuProps extends OptionProps {
  note: ReactNode;
  page: Page;
  setPage: (page: Page) => void;
  close: () => void;
  snap: () => Promise<void>;
  activeId: string | null;
  version: number;
  quality: QualityStatus;
  radio: RadioStatus;
}

export function FlightMenu({
  note,
  page,
  setPage,
  close,
  handle,
  params,
  telemetry,
  snap,
  activeId,
  version,
  quality,
  radio,
}: MenuProps) {
  const { t, format } = useUi();
  const { viewportControls } = useFlightContext();
  const [sharing, setSharing] = useState<{ frame: FlightFrame; initial?: string }>();
  const currentFrame = () => ({
    ...describeFrame(params, handle.getTelemetry()),
    view: handle.getView(),
  });
  const [storage, setStorage] = useState(false);
  const [recent, setRecent] = useState(preferences.recent.read);
  const modal = useRef<HTMLDialogElement>(null);
  const [wasPaused] = useState(() => viewportControls.state.paused);
  useLayoutEffect(() => {
    const el = modal.current!;
    el.showModal();
    viewportControls.setPaused(true);
    return () => {
      el.close();
      viewportControls.setPaused(wasPaused);
    };
  }, [viewportControls, wasPaused]);
  useLayoutEffect(() => {
    const active = modal.current?.querySelector<HTMLButtonElement>(
      '[data-destination-tab="' + page + '"]',
    );
    active?.focus({ preventScroll: true });
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [page]);
  const options = { handle, params, telemetry };
  const departure = useDepartureState({
    aircraft: params.aircraft,
    weather: params.weather,
    quality: quality.mode,
  });
  const confirmDeparture = (selection: LaunchSelection) => {
    if (selection.aircraft !== params.aircraft) void handle.setAircraft(selection.aircraft);
    if (selection.weather !== params.weather) handle.setWeather(selection.weather);
    if (selection.quality !== quality.mode) handle.setQuality(selection.quality);
    handle.teleportToLocation({
      id: selection.location.id,
      lat: selection.location.lat,
      lon: selection.location.lon,
      label: selection.location.name,
      regionTag: selection.location.subtitle,
      headingDeg: selection.location.headingDeg,
      recommendedAltM: selection.location.recommendedAltM,
    });
    close();
  };
  const pane = () => {
    switch (page) {
      case 'depart':
        return (
          <DeparturePanel
            state={departure}
            context="inflight"
            confirmLabel="Aller à ce départ"
            onConfirm={confirmDeparture}
          />
        );
      case 'atlas':
        return (
          <Destinations
            recent={recent}
            activeId={activeId}
            onImport={(initial) => setSharing({ frame: currentFrame(), initial })}
            onFly={(place, lens) => {
              handle.teleportToLocation(overflight(place, lens));
              if (lens) handle.setShot(lens);
              close();
            }}
          />
        );
      case 'hangar':
        return <Hangar handle={handle} aircraft={params.aircraft} />;
      case 'flight':
        return <FlightOptions {...options} close={close} />;
      case 'conditions':
        return <Conditions {...options} />;
      case 'graphics':
        return <Graphics handle={handle} quality={quality} />;
      case 'audio':
        return <AudioPanel {...options} radio={radio} />;
      case 'album':
        return (
          <Album
            share={(frame) => setSharing({ frame })}
            version={version}
            handle={handle}
            close={close}
            snap={snap}
          />
        );
    }
  };
  return (
    <dialog
      ref={modal}
      className="tf-ui tf-dialog"
      aria-label={t('menu.title')}
      onCancel={(e) => {
        e.preventDefault();
        if (
          e.target === e.currentTarget &&
          !e.currentTarget.querySelector('[role="dialog"][data-open]')
        )
          close();
      }}
      onKeyDown={(event) => {
        if (
          (event.target instanceof Element &&
            event.target.closest('input,textarea,[contenteditable]')) ||
          event.nativeEvent.isComposing ||
          event.defaultPrevented ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.repeat
        )
          return;
        if (event.code === APP_KEYS.photograph && !event.shiftKey) {
          event.preventDefault();
          void snap();
        }
        if (event.code === 'BracketRight' || event.code === 'BracketLeft') {
          event.preventDefault();
          const index = MENU_TABS.findIndex((tab) => tab[0] === page);
          setPage(
            MENU_TABS[
              (index + MENU_TABS.length + (event.code === 'BracketRight' ? 1 : -1)) %
                MENU_TABS.length
            ]![0],
          );
        }
      }}
    >
      <UnifiedMenu
        context="inflight"
        page={page}
        setPage={setPage}
        sessionTitle={format.place(activeId, telemetry.locationLabel)}
        sessionDetail={
          FLEET[params.aircraft].model + ' · ' + format.number(Math.round(telemetry.posY)) + ' m'
        }
        primaryLabel={t(wasPaused ? 'menu.return' : 'menu.resume')}
        onPrimary={close}
        headerExtra={
          <Button
            className="tf-storage-trigger"
            aria-haspopup="dialog"
            title={t('space.title')}
            aria-label={t('space.title')}
            onClick={() => setStorage(true)}
          >
            <Database size={17} />
            <span>{t('space.title')}</span>
          </Button>
        }
        footerExtra={
          <div className="tf-export">
            <Button
              className="tf-share-open"
              aria-label={t('flyby.title')}
              aria-haspopup="dialog"
              onClick={() => {
                setSharing({ frame: currentFrame() });
              }}
            >
              <Share2 size={17} />
              <span>{t('flyby.title')}</span>
            </Button>
            {page !== 'album' && (
              <Button onClick={snap}>
                <Camera size={16} />
                {t('menu.photograph')} <kbd>{keycap(APP_KEYS.photograph)}</kbd>
              </Button>
            )}
          </div>
        }
      >
        {() => pane()}
      </UnifiedMenu>
      {sharing && (
        <FlybyDialog
          {...sharing}
          handle={handle}
          dismiss={() => setSharing(undefined)}
          resume={close}
        />
      )}
      {storage && (
        <DeviceStorage
          dismiss={() => setStorage(false)}
          recentCleared={() => setRecent([])}
          manage={() => {
            setStorage(false);
            setPage('album');
          }}
        />
      )}
      {note}
    </dialog>
  );
}
