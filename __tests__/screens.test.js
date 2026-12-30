// Smoke test: every one of the 40 screens renders without throwing.
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import Root from '../src/phone/Root';
import { MASCOT_XML } from '../src/assets/mascotXml';
import { SCREENS } from '../src/flow';
import { enter, useStore } from '../src/world/store';

jest.useFakeTimers();

// The JS renderer accepts CSS calc(), but Android's SVGLength parses a number.
test.each(Object.keys(MASCOT_XML))('mascot %s uses numeric SVG stroke widths', pose => {
  const widths = [...MASCOT_XML[pose].matchAll(/stroke-width="([^"]*)"/g)];
  expect(widths.length).toBeGreaterThan(0);
  for (const [, width] of widths) {
    expect(width).toMatch(/^\d+(?:\.\d+)?$/);
  }
});

describe('Parkit screens', () => {
  test.each(SCREENS.map((s) => [s.id]))('renders %s', async (id) => {
    let tree;
    await act(async () => {
      enter('A', id);
    });
    await act(async () => {
      tree = ReactTestRenderer.create(<Root />);
    });
    await act(async () => {
      jest.advanceTimersByTime(2500);
    });
    expect(tree.toJSON()).toBeTruthy();
    await act(async () => {
      tree.unmount();
    });
  });

  test('language switch to German still renders', async () => {
    useStore.setState({ lang: 'de' });
    let tree;
    await act(async () => {
      enter('A', 'home');
      tree = ReactTestRenderer.create(<Root />);
    });
    expect(tree.toJSON()).toBeTruthy();
    await act(async () => { tree.unmount(); });
    useStore.setState({ lang: 'en' });
  });
});
