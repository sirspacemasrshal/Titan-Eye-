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

import { colors as nativeColors, radius, space, touch, webTheme as web } from './theme';

const colors = web
  ? {
      ...nativeColors,
      bg: '#f4f7fa',
      text: '#112d42',
      primary: '#006d72',
      border: '#dae4e9',
      muted: '#546979',
    }
  : nativeColors;

export function Screen({ children, scrollEnabled = true }: { children: ReactNode; scrollEnabled?: boolean }) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.screenContent}
      keyboardShouldPersistTaps="handled"
      scrollEnabled={scrollEnabled}
    >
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
        (pressed || off) && { opacity: web ? 0.6 : 0.75 },
        off && !web && { backgroundColor: '#e3ebf1', borderWidth: 0, opacity: 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={!web || variant === 'secondary' ? colors.primary : colors.primaryText} />
      ) : (
        <Text
          style={[
            styles.buttonText,
            variant === 'secondary' && { color: colors.primary },
            !web && off && { color: '#5a6e7e' },
          ]}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <Label>{label}</Label>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[styles.input, !web && props.multiline && { minHeight: 84, textAlignVertical: 'top' }]}
        {...props}
      />
    </View>
  );
}

export function Banner({ children, tone }: { children: ReactNode; tone: 'warn' | 'error' | 'ok' }) {
  const bg = tone === 'warn' ? colors.warnBg : tone === 'error' ? colors.errorBg : colors.okBg;
  const ink = tone === 'error' ? colors.missing : tone === 'ok' ? colors.present : '#785018';
  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      <Text style={[styles.body, !web && { color: ink, fontSize: 14, lineHeight: 20 }]}>{children}</Text>
    </View>
  );
}

/** Single-choice row of chips. */
/**
 * A row of option chips. Pass `onClear` to make the selection removable:
 * tapping the chip that is already selected then calls `onClear` instead
 * of re-selecting it.
 */
export function Choice<T extends string>({
  options,
  value,
  onChange,
  onClear,
  disabled,
}: {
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
            style={[
              styles.chip,
              { borderColor: web || selected || o.color ? color : colors.border },
              selected && { backgroundColor: color },
              disabled && { opacity: 0.5 },
            ]}
          >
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

export function NavRow({
  title,
  subtitle,
  onPress,
  right,
}: {
  title: string;
  subtitle?: string;
  onPress: () => void;
  right?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, styles.navRow, pressed && { opacity: 0.7 }]}
    >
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
  screenContent: {
    width: '100%',
    maxWidth: web ? 920 : 700,
    alignSelf: 'center',
    padding: space.lg,
    gap: space.md,
    paddingBottom: space.xl * 2,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: web ? 15 : radius,
    padding: web ? 20 : space.lg,
    gap: space.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: {
    ...(!web && { lineHeight: 25, letterSpacing: -0.4 }),
    fontSize: web ? 20 : 19,
    fontWeight: '700',
    color: colors.text,
  },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  body: { lineHeight: web ? 21 : 22, fontSize: 15, color: colors.text },
  muted: { color: colors.muted },
  button: {
    maxWidth: '100%',
    paddingVertical: 8,
    minHeight: web ? 42 : touch,
    borderRadius: web ? radius : 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonSecondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: web ? '#b4cfd0' : '#bcd2df' },
  buttonDanger: { backgroundColor: colors.missing },
  buttonText: {
    textAlign: 'center',
    fontSize: web ? 14 : 15,
    fontWeight: web ? '600' : '700',
    color: colors.primaryText,
  },
  input: {
    paddingVertical: 10,
    minHeight: web ? 44 : touch,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: web ? radius : 13,
    paddingHorizontal: space.md,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.card,
  },
  banner: { borderRadius: web ? radius : 14, padding: space.md },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    maxWidth: '100%',
    minHeight: web ? 40 : touch,
    paddingHorizontal: space.md,
    borderRadius: web ? 20 : 14,
    borderWidth: web ? 1.5 : 1,
    justifyContent: 'center',
  },
  chipText: { fontSize: 15, fontWeight: '600' },
  row: { flexWrap: 'wrap', flexDirection: 'row', alignItems: 'center', gap: space.sm },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64 },
  navTitle: { fontSize: 17, fontWeight: '600', color: colors.text },
  chevron: { fontSize: 28, color: colors.muted },
});
