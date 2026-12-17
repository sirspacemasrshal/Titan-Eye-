import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';

import { colors, radius, space, touch } from './theme';

export function Screen({ children, scrollEnabled = true }: { children: ReactNode; scrollEnabled?: boolean }) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.screenContent}
      keyboardShouldPersistTaps="handled"
      scrollEnabled={scrollEnabled}>
      {children}
    </ScrollView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

export function Label({ children }: { children: ReactNode }) {
  return <Text style={styles.label}>{children}</Text>;
}

export function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <Text style={[styles.body, muted && styles.muted]}>{children}</Text>;
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  busy?: boolean;
};

export function Button({ title, onPress, variant = 'primary', disabled, busy }: ButtonProps) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'danger' && styles.buttonDanger,
        (pressed || off) && { opacity: 0.6 },
      ]}>
      {busy ? (
        <ActivityIndicator color={variant === 'secondary' ? colors.primary : colors.primaryText} />
      ) : (
        <Text style={[styles.buttonText, variant === 'secondary' && { color: colors.primary }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <Label>{label}</Label>
      <TextInput placeholderTextColor={colors.muted} style={styles.input} {...props} />
    </View>
  );
}

export function Banner({ children, tone }: { children: ReactNode; tone: 'warn' | 'error' | 'ok' }) {
  const bg = tone === 'warn' ? colors.warnBg : tone === 'error' ? colors.errorBg : colors.okBg;
  return <View style={[styles.banner, { backgroundColor: bg }]}><Text style={styles.body}>{children}</Text></View>;
}

/** Single-choice row of chips. */
/**
 * A row of option chips. Pass `onClear` to make the selection removable:
 * tapping the chip that is already selected then calls `onClear` instead
 * of re-selecting it.
 */
export function Choice<T extends string>({ options, value, onChange, onClear, disabled }: {
  options: { value: T; label: string; color?: string }[];
  value: T | null | undefined;
  onChange: (v: T) => void;
  onClear?: () => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.choiceRow}>
      {options.map((o) => {
        const selected = o.value === value;
        const color = o.color ?? colors.primary;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={() => (selected && onClear ? onClear() : onChange(o.value))}
            style={[styles.chip, { borderColor: color }, selected && { backgroundColor: color }, disabled && { opacity: 0.5 }]}>
            <Text style={[styles.chipText, { color: selected ? colors.primaryText : color }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function NavRow({ title, subtitle, onPress, right }: {
  title: string; subtitle?: string; onPress: () => void; right?: ReactNode;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, styles.navRow, pressed && { opacity: 0.7 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.navTitle}>{title}</Text>
        {subtitle ? <Text style={[styles.body, styles.muted]}>{subtitle}</Text> : null}
      </View>
      {right}
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  screenContent: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
  card: { backgroundColor: colors.card, borderRadius: radius, padding: space.lg, gap: space.sm, borderWidth: 1, borderColor: colors.border },
  title: { fontSize: 20, fontWeight: '700', color: colors.text },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  body: { fontSize: 16, color: colors.text },
  muted: { color: colors.muted },
  button: { minHeight: touch, borderRadius: radius, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonSecondary: { backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.primary },
  buttonDanger: { backgroundColor: colors.missing },
  buttonText: { fontSize: 16, fontWeight: '700', color: colors.primaryText },
  input: { minHeight: touch, borderWidth: 1, borderColor: colors.border, borderRadius: radius, paddingHorizontal: space.md, fontSize: 16, color: colors.text, backgroundColor: colors.card },
  banner: { borderRadius: radius, padding: space.md },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 40, paddingHorizontal: space.md, borderRadius: 20, borderWidth: 1.5, justifyContent: 'center' },
  chipText: { fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64 },
  navTitle: { fontSize: 17, fontWeight: '600', color: colors.text },
  chevron: { fontSize: 28, color: colors.muted },
});
