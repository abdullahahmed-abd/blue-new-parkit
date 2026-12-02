// Smoke test: every one of the 40 screens renders without throwing.
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import Root from '../src/phone/Root';
import { SCREENS } from '../src/flow';
import { enter, useStore } from '../src/world/store';

jest.useFakeTimers();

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
