import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type PanResponderInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

/**
 * A wrapping grid whose items can be reordered by long-pressing one and
 * dragging it. The lifted item follows the finger, the others slide into the
 * slots they will take, and onReorder(from, to) fires on drop.
 *
 * Items keep their own Pressable: renderItem gets `dragHandlers` to spread on
 * it, so a tap still opens the item and only a long press starts a drag.
 * onDragActiveChange lets the parent turn off its ScrollView while dragging,
 * so the page doesn't scroll under the finger.
 */

type Rect = { x: number; y: number; width: number; height: number };

export type SortableDragHandlers = {
  onLongPress: () => void;
  onPressOut: () => void;
  delayLongPress: number;
};

type SortableGridProps<T> = {
  items: T[];
  keyExtractor: (item: T) => string;
  renderItem: (
    item: T,
    info: {
      index: number;
      isActive: boolean;
      dragHandlers?: SortableDragHandlers;
    },
  ) => React.ReactNode;
  onReorder?: (fromIndex: number, toIndex: number) => void;
  onDragActiveChange?: (active: boolean) => void;
  style?: StyleProp<ViewStyle>;
  itemStyle?: StyleProp<ViewStyle>;
};

const LONG_PRESS_MS = 350;
const SPRING = { useNativeDriver: true, friction: 9, tension: 90 } as const;

function SortableGrid<T>({
  items,
  keyExtractor,
  renderItem,
  onReorder,
  onDragActiveChange,
  style,
  itemStyle,
}: SortableGridProps<T>) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const layouts = useRef<Record<string, Rect>>({});
  const offsets = useRef<Record<string, Animated.ValueXY>>({});
  const lift = useRef(new Animated.Value(0)).current;
  const drag = useRef({
    key: null as string | null,
    from: -1,
    hover: -1,
    panning: false,
  });
  const pendingReset = useRef(false);
  const responders = useRef<Record<string, PanResponderInstance>>({});
  // Handlers read the latest props through refs; the responders are built once.
  const latest = useRef({ items, keyExtractor, onReorder, onDragActiveChange });
  latest.current = { items, keyExtractor, onReorder, onDragActiveChange };

  const offsetFor = (key: string) => {
    if (!offsets.current[key])
      offsets.current[key] = new Animated.ValueXY({ x: 0, y: 0 });
    return offsets.current[key];
  };

  // After a drop the parent re-renders in the new order; zero the offsets in
  // the same frame so items don't jump back to their old slots.
  useLayoutEffect(() => {
    if (!pendingReset.current) return;
    pendingReset.current = false;
    Object.values(offsets.current).forEach(v => v.setValue({ x: 0, y: 0 }));
  }, [items]);

  const slotRect = (index: number) => {
    const { items: list, keyExtractor: getKey } = latest.current;
    const item = list[index];
    return item ? layouts.current[getKey(item)] : undefined;
  };

  const hoverIndexAt = (cx: number, cy: number) => {
    const { items: list } = latest.current;
    let best = drag.current.from;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < list.length; i += 1) {
      const r = slotRect(i);
      if (!r) continue;
      if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height)
        return i;
      const d = Math.hypot(cx - (r.x + r.width / 2), cy - (r.y + r.height / 2));
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  };

  const shiftOthers = (from: number, hover: number) => {
    const { items: list, keyExtractor: getKey } = latest.current;
    list.forEach((item, i) => {
      if (i === from) return;
      let target = i;
      if (from < hover && i > from && i <= hover) target = i - 1;
      else if (from > hover && i >= hover && i < from) target = i + 1;
      const own = slotRect(i);
      const dest = slotRect(target);
      const toValue =
        own && dest ? { x: dest.x - own.x, y: dest.y - own.y } : { x: 0, y: 0 };
      Animated.spring(offsetFor(getKey(item)), { ...SPRING, toValue }).start();
    });
  };

  const startDrag = (key: string) => {
    const {
      items: list,
      keyExtractor: getKey,
      onReorder: reorder,
    } = latest.current;
    if (!reorder || list.length < 2) return;
    const index = list.findIndex(item => getKey(item) === key);
    if (index < 0) return;
    drag.current = { key, from: index, hover: index, panning: false };
    setActiveKey(key);
    latest.current.onDragActiveChange?.(true);
    Animated.spring(lift, { ...SPRING, toValue: 1 }).start();
  };

  const endDrag = (commit: boolean) => {
    const { key, from, hover } = drag.current;
    if (!key) return;
    drag.current = { key: null, from: -1, hover: -1, panning: false };
    Animated.spring(lift, { ...SPRING, toValue: 0 }).start();
    latest.current.onDragActiveChange?.(false);

    const moved = commit && hover !== from && hover >= 0;
    const own = slotRect(from);
    const dest = slotRect(moved ? hover : from);
    const toValue =
      own && dest ? { x: dest.x - own.x, y: dest.y - own.y } : { x: 0, y: 0 };
    Animated.spring(offsetFor(key), { ...SPRING, toValue }).start(() => {
      setActiveKey(null);
      if (moved) {
        pendingReset.current = true;
        latest.current.onReorder?.(from, hover);
      } else {
        Object.values(offsets.current).forEach(v => v.setValue({ x: 0, y: 0 }));
      }
    });
    if (!moved) shiftOthers(from, from);
  };

  const responderFor = (key: string) => {
    if (responders.current[key]) return responders.current[key];
    const isMine = () => drag.current.key === key;
    responders.current[key] = PanResponder.create({
      // Take the touch from the item's Pressable once a long press has lifted it.
      onMoveShouldSetPanResponderCapture: isMine,
      onMoveShouldSetPanResponder: isMine,
      onPanResponderGrant: () => {
        drag.current.panning = true;
      },
      onPanResponderMove: (_e, g) => {
        if (!isMine()) return;
        offsetFor(key).setValue({ x: g.dx, y: g.dy });
        const r = slotRect(drag.current.from);
        if (!r) return;
        const hover = hoverIndexAt(
          r.x + r.width / 2 + g.dx,
          r.y + r.height / 2 + g.dy,
        );
        if (hover !== drag.current.hover) {
          drag.current.hover = hover;
          shiftOthers(drag.current.from, hover);
        }
      },
      onPanResponderRelease: () => endDrag(true),
      onPanResponderTerminate: () => endDrag(false),
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    });
    return responders.current[key];
  };

  const handleLayout = useCallback(
    (key: string) => (e: LayoutChangeEvent) => {
      layouts.current[key] = e.nativeEvent.layout;
    },
    [],
  );

  return (
    <View style={style}>
      {items.map((item, index) => {
        const key = keyExtractor(item);
        const isActive = activeKey === key;
        const offset = offsetFor(key);
        const dragHandlers: SortableDragHandlers | undefined = onReorder
          ? {
              delayLongPress: LONG_PRESS_MS,
              onLongPress: () => startDrag(key),
              // Lifted but released without moving: drop it back in place.
              // Deferred because the pan grant (which keeps the drag) can land
              // in the same tick as the Pressable's press-out.
              onPressOut: () => {
                requestAnimationFrame(() => {
                  if (drag.current.key === key && !drag.current.panning)
                    endDrag(false);
                });
              },
            }
          : undefined;
        return (
          <Animated.View
            key={key}
            onLayout={handleLayout(key)}
            {...(onReorder ? responderFor(key).panHandlers : null)}
            style={[
              itemStyle,
              isActive && styles.active,
              {
                transform: [
                  { translateX: offset.x },
                  { translateY: offset.y },
                  ...(isActive
                    ? [
                        {
                          scale: lift.interpolate({
                            inputRange: [0, 1],
                            outputRange: [1, 1.06],
                          }),
                        },
                      ]
                    : []),
                ],
              },
            ]}
          >
            {renderItem(item, { index, isActive, dragHandlers })}
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  active: {
    zIndex: 10,
    elevation: 12,
    opacity: 0.95,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
});

export default SortableGrid;
