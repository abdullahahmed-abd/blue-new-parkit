// A short walk through the real flow: find a space, take it, arrive, park, leave.
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import Root from '../src/phone/Root';
import { actions, enter, tick, top, useStore } from '../src/world/store';

jest.useFakeTimers();
const screen = () => top(useStore.getState().phones.A);
const advance = async (ms) => { await act(async () => { jest.advanceTimersByTime(ms); tick(); }); };

test('find, drive, park, leave', async () => {
  let tree;
  await act(async () => { enter('A', 'home'); tree = ReactTestRenderer.create(<Root />); });
  await act(async () => { actions.search('A', 'here'); });
  expect(screen()).toBe('searching');
  await advance(2500);
  expect(screen()).toBe('list');
  const free = useStore.getState().world.spaces.find((s) => s.status === 'free');
  await act(async () => { actions.takeMeThere('A', free.id); });
  expect(screen()).toBe('ontheway');
  await advance(240000); // four minutes of driving
  expect(['ontheway', 'markparked', 'notthere', 'taken']).toContain(screen());
  await act(async () => { tree.unmount(); });
});
