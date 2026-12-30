import React, { useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, Text, View } from 'react-native';
import { useLang, useT } from '../lib/i18n';
import { cleanStreet, userGetHistory } from '../services/parkitApi';
import { C } from '../theme/colors';
import { ms, s } from '../theme/responsive';
import { body, din, dinC } from '../theme/typography';
import { B, Btn, CountRow, CountSign, Notice, Plaque, Screen, SignBox } from '../ui/components';
import { useActs, usePh } from '../world/store';

function formatSince(value, lang) {
  if (!value || !Number.isFinite(Date.parse(value))) return undefined;
  const month = new Date(value).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', {
    month: 'long',
  });
  return lang === 'de' ? `Seit ${month}` : `Since ${month}`;
}

export function useHistory() {
  const { userId, accountType, released } = usePh();
  const lang = useLang();
  const identity = accountType && `${accountType}:${userId}`;
  const acceptedAt = released?.acceptedAt;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const current = identity && result?.identity === identity ? result : null;
  const loading = Boolean(identity && current?.attempt !== attempt);

  useEffect(() => {
    if (!identity) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const { givenSummary } = await userGetHistory({ signal });
        if (
          !givenSummary ||
          !Array.isArray(givenSummary.tiles) ||
          !givenSummary.tiles.every(item => ['OPEN', 'TAKEN', 'EXPIRED'].includes(item?.status)) ||
          !Array.isArray(givenSummary.whereYouGaveThem) ||
          !givenSummary.whereYouGaveThem.every(item => Number.isInteger(item?.count)) ||
          !Number.isInteger(givenSummary.passedOn) ||
          !Number.isInteger(givenSummary.driversHelped)
        ) {
          throw new Error('Invalid history response');
        }
        if (!signal.aborted) setResult({ identity, attempt, summary: givenSummary });
      } catch {
        if (!signal.aborted) {
          setResult(prev => ({
            identity,
            attempt,
            failed: true,
            summary: prev?.identity === identity ? prev.summary : null,
          }));
        }
      }
    }
    // LEAVE is queued. Give it a moment on first open, then allow immediate refresh.
    const delay = !attempt && acceptedAt ? acceptedAt + 1500 - Date.now() : 0;
    let timer;
    if (delay > 0) timer = setTimeout(load, delay);
    else load();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [identity, attempt, acceptedAt]);

  return {
    summary: current?.summary,
    since: formatSince(current?.summary?.since, lang),
    loading,
    failed: !loading && current?.failed,
    refresh: () => setAttempt(n => n + 1),
  };
}

export function HistoryCounts({ history }) {
  const t = useT();
  const { summary, loading, failed, refresh } = history;
  const number = value => (
    <Text numberOfLines={1} adjustsFontSizeToFit style={dinC(60, 0, C.white)}>
      {value}
    </Text>
  );
  return (
    <>
      {summary && (
        <CountRow>
          <CountSign
            tone="blue"
            num={number(summary.passedOn)}
            label={t('Passed on', 'Weitergegeben')}
          />
          <CountSign
            tone="green"
            num={number(summary.driversHelped)}
            label={t('Drivers helped', 'Fahrern geholfen')}
          />
        </CountRow>
      )}
      {loading && !summary && (
        <ActivityIndicator
          color={C.blue}
          accessibilityLabel={t('Loading history', 'Verlauf wird geladen')}
        />
      )}
      {failed && (
        <>
          <Notice>
            {t('Couldn’t load your latest history.', 'Dein Verlauf konnte nicht geladen werden.')}
          </Notice>
          <Btn kind="outline" onPress={refresh}>
            {t('Try again', 'Erneut versuchen')}
          </Btn>
        </>
      )}
    </>
  );
}

function historyStreet(item) {
  return cleanStreet(item.street) || cleanStreet(item.streetName);
}

function RecentSpaces({ summary }) {
  const t = useT();
  const tiles = summary.tiles.slice(0, 30);
  if (!tiles.length) return null;
  const taken = tiles.filter(item => item.status === 'TAKEN').length;
  const expired = tiles.filter(item => item.status === 'EXPIRED').length;
  const open = tiles.length - taken - expired;
  const statusLabels = {
    TAKEN: t('Taken by someone', 'Übernommen'),
    OPEN: t('Waiting for a driver', 'Wartet auf einen Fahrer'),
    EXPIRED: t('Reached nobody', 'Niemanden erreicht'),
  };
  const caption = [
    t(`${taken} taken by someone`, `${taken} übernommen`),
    t(`${expired} reached nobody`, `${expired} niemanden erreicht`),
    open && t(`${open} waiting`, `${open} offen`),
  ].filter(Boolean).join(' · ');
  return (
    <>
      <Plaque quiet style={{ gap: ms(10), paddingHorizontal: s(13), paddingVertical: ms(12) }}>
        {summary.passedOn > tiles.length && (
          <Text style={din(11, 1, C.grey)}>
            {t(`Latest ${tiles.length}`, `Letzte ${tiles.length}`)}
          </Text>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: s(10) }}>
          {tiles.map(({ status, ...item }, i) => (
            <View
              key={i}
              accessible
              accessibilityLabel={[historyStreet(item), statusLabels[status]].filter(Boolean).join(', ')}
              style={{ width: '16.6666%', alignItems: 'center' }}
            >
              <SignBox
                fill={status === 'EXPIRED' ? '#99B5D8' : C.blue}
                inset={2} ring={2} radius={7}
                style={{ width: '82%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={din(20, 0, C.white)}>P</Text>
                {status !== 'EXPIRED' && (
                  <View style={{
                    position: 'absolute', right: -3, top: -4, width: ms(12), height: ms(12),
                    borderRadius: ms(6), borderWidth: 1.5, borderColor: C.white,
                    backgroundColor: status === 'TAKEN' ? C.green : C.amber,
                  }} />
                )}
              </SignBox>
            </View>
          ))}
        </View>
        <Text style={din(11, 1, C.grey, { textAlign: 'center' })}>{caption}</Text>
      </Plaque>
      {expired > 0 && (
        <Notice>
          <B color={C.ink}>{t(`${expired} reached nobody. `, `${expired} haben niemanden erreicht. `)}</B>
          {t('Nobody was nearby at that minute. It happens, and it is not wasted.',
            'In dem Moment war niemand in der Nähe. Das passiert. Dein Beitrag zählt trotzdem.')}
        </Notice>
      )}
    </>
  );
}

function streetRows(summary) {
  const rows = new Map();
  const add = (item, count) => {
    const street = historyStreet(item);
    if (!street) return;
    const key = street.toLowerCase();
    const prev = rows.get(key);
    rows.set(key, { street: prev?.street || street, count: (prev?.count || 0) + count });
  };
  summary.whereYouGaveThem.forEach(item => add(item, item.count));
  if (!rows.size && summary.tiles.length === summary.passedOn) {
    summary.tiles.forEach(item => add(item, 1));
  }
  return Array.from(rows.values()).sort((a, b) => b.count - a.count);
}

export function Given() {
  const t = useT();
  const acts = useActs();
  const history = useHistory();
  const { summary } = history;
  const streets = summary ? streetRows(summary) : [];
  return (
    <Screen
      left={t('Your streets', 'Deine Straßen')}
      right={history.since}
      back
      refreshControl={
        <RefreshControl
          refreshing={Boolean(summary && history.loading)}
          onRefresh={history.refresh}
          tintColor={C.blue}
          colors={[C.blue]}
        />
      }
      foot={
        <Btn kind="outline" onPress={() => acts.reset('home')}>
          {t('Back to the map', 'Zurück zur Karte')}
        </Btn>
      }
    >
      <HistoryCounts history={history} />
      {summary?.passedOn === 0 && (
        <Notice>
          {t(
            'Leave a spot to start passing spaces on!',
            'Gib deinen ersten Parkplatz weiter, wenn du losfährst!',
          )}
        </Notice>
      )}
      {summary?.passedOn > 0 && (
        <>
          <RecentSpaces summary={summary} />
          <Plaque quiet style={{ paddingVertical: ms(10), paddingHorizontal: s(16) }}>
            <Text style={[din(10.5, 1.5, '#8191A8'), { marginBottom: ms(8) }]}>
              {t('Where you gave them', 'Wo du sie weitergegeben hast')}
            </Text>
            {!streets.length && (
              <Text style={body(14, C.grey)}>
                {t('No street names were saved for these spaces.', 'Für diese Plätze wurden keine Straßennamen gespeichert.')}
              </Text>
            )}
            {streets.map(({ street, count }, i) => (
              <View key={street} style={{
                flexDirection: 'row', alignItems: 'center', gap: s(10),
                paddingVertical: ms(5), borderTopWidth: i ? 1 : 0, borderColor: C.line,
              }}>
                <Text style={[din(13, 0.6, C.ink), { flex: 1 }]}>{street}</Text>
                <Text style={dinC(20, 0, C.blue)}>{count}</Text>
              </View>
            ))}
          </Plaque>
          <Text style={[body(16, C.ink), { textAlign: 'center' }]}>
            {t('Parking in your neighborhood is a little easier because of you.',
              'Dank dir ist das Parken in deiner Nachbarschaft etwas einfacher.')}
          </Text>
        </>
      )}
    </Screen>
  );
}
