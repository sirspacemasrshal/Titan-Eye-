import { useEffect, useRef, useState } from 'react';
import { type GestureResponderEvent, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Button } from './components';
import { colors, radius } from './theme';

type Point = [number, number];

function toPath(stroke: Point[]): string {
  if (stroke.length === 0) return '';
  const [first, ...rest] = stroke;
  const start = `M${first[0].toFixed(1)} ${first[1].toFixed(1)}`;
  // A tap (single point) still leaves a visible dot.
  if (rest.length === 0) return `${start} l0.1 0.1`;
  return start + rest.map(([x, y]) => ` L${x.toFixed(1)} ${y.toFixed(1)}`).join('');
}

export function signatureToSvg(strokes: Point[][], width: number, height: number): string {
  const paths = strokes
    .map((s) => `<path d="${toPath(s)}" fill="none" stroke="#000" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(width)} ${Math.round(height)}" width="${Math.round(width)}" height="${Math.round(height)}"><rect width="100%" height="100%" fill="#fff"/>${paths}</svg>`;
}

type Props = {
  label: string;
  /** Called with SVG markup after each stroke, or null when cleared. */
  onChange: (svg: string | null) => void;
  /** Lets the screen stop scrolling while the person signs. */
  onDrawingChange?: (drawing: boolean) => void;
};

const HEIGHT = 180;

export function SignaturePad({ label, onChange, onDrawingChange }: Props) {
  // Rendered state.
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [current, setCurrent] = useState<Point[]>([]);
  const [width, setWidth] = useState(0);

  // Working copy for the touch handlers (read/written only inside handlers).
  const live = useRef({ strokes: [] as Point[][], current: [] as Point[], width: 0, onChange, onDrawingChange });
  useEffect(() => {
    live.current.onChange = onChange;
    live.current.onDrawingChange = onDrawingChange;
    live.current.width = width;
  });

  // Touch handling via the View responder props (plain event handlers).
  const onGrant = (e: GestureResponderEvent) => {
    const l = live.current;
    l.onDrawingChange?.(true);
    l.current = [[e.nativeEvent.locationX, e.nativeEvent.locationY]];
    setCurrent(l.current);
  };
  const onMove = (e: GestureResponderEvent) => {
    const l = live.current;
    l.current = [...l.current, [e.nativeEvent.locationX, e.nativeEvent.locationY]];
    setCurrent(l.current);
  };
  const onRelease = () => {
    const l = live.current;
    if (l.current.length === 0) return;
    l.strokes = [...l.strokes, l.current];
    l.current = [];
    setStrokes(l.strokes);
    setCurrent([]);
    l.onDrawingChange?.(false);
    l.onChange(signatureToSvg(l.strokes, l.width || 300, HEIGHT));
  };

  const clear = () => {
    live.current.strokes = [];
    live.current.current = [];
    setStrokes([]);
    setCurrent([]);
    onChange(null);
  };

  const empty = strokes.length === 0 && current.length === 0;

  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={styles.pad}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={onGrant}
        onResponderMove={onMove}
        onResponderRelease={onRelease}
        onResponderTerminate={onRelease}>
        <Svg width="100%" height={HEIGHT}>
          {[...strokes, current].map((s, i) => (
            <Path key={i} d={toPath(s)} fill="none" stroke="#000" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </Svg>
        {empty ? <Text pointerEvents="none" style={styles.hint}>Sign here</Text> : null}
      </View>
      <Button title="Clear signature" variant="secondary" onPress={clear} disabled={strokes.length === 0} />
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, textTransform: 'uppercase' },
  pad: { height: HEIGHT, borderWidth: 1.5, borderColor: colors.border, borderStyle: 'dashed', borderRadius: radius, backgroundColor: '#fff', overflow: 'hidden' },
  hint: { position: 'absolute', alignSelf: 'center', top: HEIGHT / 2 - 10, color: colors.muted, fontSize: 16 },
});
