// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createFlightQuality, FLIGHT_BUDGETS } from '@engine/core/flight-quality';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { createLanguageSession } from '@/i18n/session';
import { LaunchScreen } from '@/ui/LaunchScreen';
import type { LaunchSelection } from '@/ui/menu/DeparturePanel';
import { MENU_TABS } from '@/ui/menu/UnifiedMenu';

beforeAll(() => {
  Object.assign(HTMLElement.prototype, { scrollIntoView() {}, getAnimations: () => [] });
  Object.assign(globalThis, {
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

async function show(children: ReactNode) {
  const session = await createLanguageSession({
    saved: 'fr',
    languages: ['fr'],
    save: () => true,
  });
  render(<LanguageProvider session={session}>{children}</LanguageProvider>);
}

describe('unified menu', () => {
  it('exposes the same eight sections before takeoff and in flight', () => {
    expect(MENU_TABS.map(([id]) => id)).toEqual([
      'depart',
      'atlas',
      'hangar',
      'flight',
      'conditions',
      'audio',
      'graphics',
      'album',
    ]);
  });

  it('shows the preflight state, every tab, and functional hangar/conditions/graphics', async () => {
    const user = userEvent.setup();
    const onLaunch = vi.fn<(selection: LaunchSelection) => void>();
    await show(<LaunchScreen onLaunch={onLaunch} />);

    expect(screen.getByText('Avant décollage')).toBeTruthy();

    // Optional PayPal support stays discreet in the menu footer.
    const support = screen.getByRole('link', { name: 'Soutenir via PayPal' });
    expect(support.getAttribute('href')).toBe(
      'https://www.paypal.com/qrcodes/managed/1e6bf19e-b7ea-45c5-89d6-62e0c1f92a93?utm_source=consweb_more',
    );
    expect(support.getAttribute('target')).toBe('_blank');
    expect(support.getAttribute('rel')).toContain('noopener');
    // Fred first, then Felix Yang, the original author.
    const authorSupport = screen.getByRole('link', {
      name: 'Soutenir Felix Yang, auteur initial',
    });
    expect(authorSupport.getAttribute('href')).toBe(
      'https://www.paypal.com/paypalme/felixyang75',
    );
    expect(authorSupport.getAttribute('target')).toBe('_blank');
    expect(authorSupport.getAttribute('rel')).toContain('noopener');
    expect(
      support.compareDocumentPosition(authorSupport) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText('Facultatif. Le jeu reste gratuit.')).toBeTruthy();
    expect(screen.queryByText('PREVIEW · SOUTIEN PAYPAL')).toBeNull();

    for (const label of [
      'Départ',
      'Atlas du monde',
      'Appareils',
      'Vol',
      'Météo et heure',
      'Audio',
      'Graphismes',
      'Album',
    ]) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    }

    // Départ: Pau proposes its nearest airport, Mirage first, 1500 m.
    await user.click(screen.getByRole('button', { name: 'Pau' }));
    expect(screen.getByText(/Pau Pyrénées Airport \(PUF\)/)).toBeTruthy();
    expect(screen.getByText(/Altitude de départ : 1 500 m/)).toBeTruthy();

    // Atlas is present but honestly contextual before takeoff.
    await user.click(screen.getByRole('tab', { name: 'Atlas du monde' }));
    expect(screen.getByText('Disponible en vol')).toBeTruthy();

    // Hangar, conditions and graphics already work before takeoff.
    await user.click(screen.getByRole('tab', { name: 'Appareils' }));
    expect(screen.getByText(/Dassault Mirage 2000/)).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Météo et heure' }));
    await user.click(screen.getByRole('button', { name: 'Orage' }));
    await user.click(screen.getByRole('tab', { name: 'Graphismes' }));
    await user.click(screen.getByRole('button', { name: 'Performance (portable)' }));

    await user.click(screen.getByRole('button', { name: 'Décoller' }));
    expect(onLaunch).toHaveBeenCalledTimes(1);
    const selection = onLaunch.mock.calls[0]![0];
    expect(selection.aircraft).toBe('mirage-2000');
    expect(selection.weather).toBe('thunderstorm');
    expect(selection.quality).toBe('performance');
    expect(selection.location.id).toBe('airport-puf');
    expect(selection.location.recommendedAltM).toBe(1500);
  });

  it('caps auto quality at balanced on Apple mobile and lightens performance', () => {
    expect(FLIGHT_BUDGETS.performance.screen.pixels).toBe(650_000);
    expect(FLIGHT_BUDGETS.performance.clouds.resolve).toBe(768);

    const levels: string[] = [];
    const quality = createFlightQuality((status) => levels.push(status.level), 'auto', {
      maxAutoLevel: 'balanced',
    });
    expect(quality.status().level).toBe('balanced');
    // Sustained fast frames must never promote past the cap.
    for (let i = 0; i < 40; i++) {
      for (let frame = 0; frame < 200; frame++) quality.observe(8);
    }
    expect(quality.status().level).toBe('balanced');
    expect(levels).not.toContain('high');
    expect(levels).not.toContain('ultra');
  });
});
