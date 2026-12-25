import React, { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChessIcon } from './icons';
import { C } from './theme';

/** The moves so far, on one line. A tap on one shows the board as it was then. */
export const MoveStrip: React.FC<{ moves: string[]; shownPly: number; livePly: number; looking: boolean; onLook: (ply: number | null) => void }> = ({
  moves,
  shownPly,
  livePly,
  looking,
  onLook,
}) => {
  const list = useRef<any>(null);
  const places = useRef<Record<number, number>>({});
  const width = useRef(0);

  // Keep the shown move in sight.
  const follow = () => {
    if (shownPly >= moves.length) list.current?.scrollToEnd({ animated: true });
    else list.current?.scrollTo({ x: Math.max(0, (places.current[shownPly] || 0) - width.current / 2), animated: true });
  };
  useEffect(() => {
    follow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownPly, moves.length]);

  const arrow = (icon: 'back' | 'next', to: number, label: string) => {
    const off = to < 0 || to > livePly;
    return (
      <Pressable onPress={() => onLook(to)} disabled={off} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={[styles.arrow, off && { opacity: 0.3 }]}>
        <ChessIcon name={icon} size={17} color={C.text} />
      </Pressable>
    );
  };

  return (
    <View style={styles.strip}>
      {arrow('back', shownPly - 1, 'One move back')}
      <ScrollView
        ref={list}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.list}
        contentContainerStyle={styles.content}
        onLayout={(event) => (width.current = event.nativeEvent.layout.width)}
        onContentSizeChange={follow}
      >
        {moves.length === 0 && <Text style={styles.none}>No moves yet</Text>}
        {moves.map((san, index) => {
          const ply = index + 1;
          const shown = ply === shownPly;
          return (
            <View key={ply} style={styles.item} onLayout={(event) => (places.current[ply] = event.nativeEvent.layout.x)}>
              {index % 2 === 0 && <Text style={styles.number}>{index / 2 + 1}.</Text>}
              <Pressable
                onPress={() => onLook(ply)}
                accessibilityRole="button"
                accessibilityLabel={`Move ${Math.ceil(ply / 2)}, ${ply % 2 ? 'White' : 'Black'}: ${san}`}
                accessibilityState={{ selected: shown }}
                testID={`chess-move-${ply}`}
                style={[styles.move, shown && styles.shown]}
              >
                <Text style={[styles.san, shown && { color: C.onAccent }]}>{san}</Text>
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
      {arrow('next', shownPly + 1, 'One move forward')}
      {looking && (
        <Pressable onPress={() => onLook(null)} accessibilityRole="button" accessibilityLabel="Back to now" testID="chess-now" style={styles.now}>
          <Text style={styles.nowText}>Now</Text>
        </Pressable>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  strip: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', height: 42, borderRadius: 14, backgroundColor: 'rgba(255, 255, 255, 0.035)' },
  arrow: { width: 38, height: 42, alignItems: 'center', justifyContent: 'center' },
  list: { flex: 1 },
  now: { height: 32, paddingHorizontal: 13, marginRight: 5, borderRadius: 10, justifyContent: 'center', backgroundColor: C.accent },
  nowText: { color: C.onAccent, fontSize: 13.5, fontWeight: '800' },
  content: { alignItems: 'center', paddingHorizontal: 2, gap: 2 },
  none: { color: C.muted, fontSize: 13.5 },
  item: { flexDirection: 'row', alignItems: 'center' },
  number: { color: C.muted, fontSize: 12, fontWeight: '600', marginLeft: 6 },
  move: { minHeight: 30, paddingHorizontal: 8, borderRadius: 9, justifyContent: 'center' },
  shown: { backgroundColor: C.accent },
  san: { color: C.text, fontSize: 14, fontWeight: '700' },
});
