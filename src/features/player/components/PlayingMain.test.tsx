import React from 'react';
import { View } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';

import { PlayerExpansionProvider, usePlayerExpansion } from '../PlayerExpansion';
import type { PlayerLayout } from '../playerLayout';
import PlayingMain from './PlayingMain';

const mockSong = {
  localId: 'song',
  title: 'Song',
  artist: { name: 'Artist' },
  cover: null,
  contentKind: 'song',
  durationSeconds: 60,
};

jest.mock('@/features/playback/PlayingContext', () => ({
  usePlayingState: () => ({ currentSong: mockSong, currentIndex: 0, repeatMode: 'off' }),
  usePlayingActions: () => ({ skipToNext: jest.fn(), skipToPrevious: jest.fn(), getQueue: () => [mockSong] }),
  usePlayingQueueVersion: () => 0,
}));
jest.mock('react-redux', () => ({ useSelector: () => false }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/features/theme/useRadius', () => ({ useRadius: () => ({ card: 12 }) }));
jest.mock('./PlayingProgress', () => () => null);
jest.mock('./PlayingRating', () => () => null);
jest.mock('@/components/Text', () => ({ Text: () => null }));
jest.mock('@/components/Touchable', () => () => null);
jest.mock('react-native-gesture-handler', () => {
  const pan = new Proxy({}, { get: () => () => pan });
  return {
    Gesture: { Pan: () => pan },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  };
});

const layout: PlayerLayout = {
  mode: 'stacked', coverSize: 363, columnWidth: 363, rowWidth: 363, columnGap: 0, bleed: false, inline: false,
};

type Rect = [x: number, y: number, width: number, height: number];
const native = View.prototype as unknown as { measureInWindow: jest.Mock; measureLayout: jest.Mock };

let player: ReturnType<typeof usePlayerExpansion>;
function Surface() {
  player = usePlayerExpansion();
  return (
    <View ref={player.surfaceRef}>
      <PlayingMain layout={layout} />
    </View>
  );
}

const layOutSlot = async (inWindow: Rect, inSurface: Rect, state: { expansion: number; scrollY: number }) => {
  native.measureInWindow.mockImplementation((done: (...rect: Rect) => void) => done(...inWindow));
  native.measureLayout.mockImplementation((surface: unknown, done: (...rect: Rect) => void) => {
    expect(surface === player.surfaceRef.current).toBe(true);
    done(...inSurface);
  });
  const view = await render(<PlayerExpansionProvider><Surface /></PlayerExpansionProvider>);
  player.expansion.value = state.expansion;
  player.scrollY.value = state.scrollY;
  await fireEvent(view.getByLabelText('a11y.player.coverArt'), 'layout');
  return player.fullCover.value;
};

describe('where the player says its cover belongs', () => {
  /**
   * Leaving the app as the player opens: `expansion` has arrived at 1 while
   * the views are still a screen down. The numbers are from a Pixel 7.
   */
  it('does not depend on the surface having caught up with the expansion', async () => {
    const slot = await layOutSlot([24, 997, 363, 363], [24, 134, 363, 363], { expansion: 1, scrollY: 0 });

    expect(slot).toMatchObject({ x: 24, y: 134, size: 363 });
  });

  // `measureLayout` already leaves the scroll out, and the host subtracts it as
  // it draws. Correcting for it here as well draws the cover out of its slot.
  it('is the unscrolled position, wherever the page is scrolled to', async () => {
    const slot = await layOutSlot([24, 34, 363, 363], [24, 134, 363, 363], { expansion: 1, scrollY: 100 });

    expect(slot.y).toBe(134);
  });
});
