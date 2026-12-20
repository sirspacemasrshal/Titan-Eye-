import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { operationButtons, serviceTypeLabel, statusLabel, type ServiceType } from './labels';
import { colors, radius, touch } from './theme';

export const navy = '#0d2e46';
const sky = '#2faee4';
const icons = {
  dismantling: 'M16 3a6 6 0 0 0-7 8l-6 6a2.8 2.8 0 0 0 4 4l6-6a6 6 0 0 0 8-7l-4 4-5-5 4-4Z',
  transportation:
    'M2 17V5h12v12H8m6-9h4l4 5v4h-2m-6 0h2M8 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0m12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  installation: 'M12 3 3 7v10l9 5 9-5V7L12 3ZM3 7l9 5 9-5m-9 5v10M7.5 5l9 4.5',
  engineer: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  calendar: 'M4 6h16v15H4ZM8 3v6m8-6v6M4 12h16',
  history: 'M3 4v6h6M3 10a9 9 0 1 1 2 8m7-11v6l3 2',
  document: 'M5 3h10l4 4v14H5ZM14 3v5h5M9 12h6m-6 4h6',
  signout: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  arrow: 'm9 5 7 7-7 7',
  add: 'M4 12h16M12 4v16',
  check: 'm4 12 5 5L20 6',
  transfer: 'M7 20V4M3 8l4-4 4 4M17 4v16m-4-4 4 4 4-4',
};

export function Glyph({
  name,
  size = 20,
  color = colors.primary,
}: {
  name: keyof typeof icons;
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={icons[name]} stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ServiceHero({ children }: { children?: React.ReactNode }) {
  return (
    <View style={kit.hero}>
      <View style={kit.lines} pointerEvents="none">
        <Svg width="100%" height={112} viewBox="0 0 165 124" fill="none">
          <Path d="M0 54H165M0 91H165M42 0V124M124 0V124M0 20H165" stroke="#24526c" strokeDasharray="3 4" />
          <Path d="M4 56 104 14q10-3 18 8M150 30 52 23q-12 0-16 11" stroke={sky} strokeWidth="2" />
          <Path
            d="M5 55q36-17 62-12 6 4-1 33-3 15-26 17Q18 98 11 79ZM85 40q28-16 62-11l-1 22q-2 18-21 24-23 7-30-7Z"
            fill="#15516c"
            stroke="#90e4ff"
            strokeWidth="2.5"
          />
          <Path
            d="M69 52q7-8 18-4M24 72l15-20m-7 23 9-12m66-4 13-19m-6 22 8-12M147 85v14m-7-7h14"
            stroke="#61c8ed"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </Svg>
      </View>
      <View style={kit.brand}>
        <Text style={kit.brandText}>
          Titan Eye<Text style={{ color: sky }}>+</Text>
        </Text>
      </View>
      {children}
    </View>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const [ink, backgroundColor] =
    status === 'in_progress'
      ? [colors.primary, '#e1f4ff']
      : status === 'completed'
        ? [colors.present, colors.okBg]
        : status === 'cancelled'
          ? [colors.missing, colors.errorBg]
          : [colors.muted, colors.bg];
  return (
    <View style={[kit.badge, { backgroundColor }]}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: ink }} />
      <Text style={{ color: ink, fontWeight: '700', fontSize: 12 }}>{statusLabel[status]}</Text>
    </View>
  );
}

export function ServicePicker({
  types,
  onToggle,
}: {
  types: ServiceType[];
  onToggle: (type: ServiceType) => void;
}) {
  return (
    <View style={kit.options}>
      {operationButtons(types).map((type, index) => {
        const active = types.includes(type);
        return (
          <Pressable
            key={type}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: active }}
            accessibilityLabel={serviceTypeLabel[type]}
            onPress={() => onToggle(type)}
            style={({ pressed }) => [kit.option, active && kit.selected, pressed && { opacity: 0.75 }]}
          >
            <Glyph name={type} size={24} />
            <Text style={kit.optionText}>{serviceTypeLabel[type]}</Text>
            {active && <Text style={kit.order}>{index + 1}</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}

export const kit = StyleSheet.create({
  hero: { overflow: 'hidden', backgroundColor: navy, borderRadius: radius, padding: 20, gap: 18 },
  lines: { position: 'absolute', top: 0, right: 0, width: '50%', maxWidth: 180 },
  brand: { minHeight: 64, width: '55%', justifyContent: 'center' },
  brandText: { color: '#fff', fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.8 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  option: {
    flexGrow: 1,
    flexBasis: 84,
    paddingVertical: 17,
    paddingHorizontal: 2,
    minHeight: touch,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
    gap: 9,
  },
  selected: { borderColor: colors.primary, backgroundColor: '#e1f4ff' },
  optionText: { color: colors.text, fontSize: 13, textAlign: 'center', fontWeight: '600' },
  order: {
    position: 'absolute',
    right: 4,
    top: 4,
    minWidth: 18,
    lineHeight: 18,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    borderRadius: 9,
    color: 'white',
    backgroundColor: colors.primary,
  },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  action: {
    minHeight: touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#80dcff',
  },
  actionText: { color: navy, fontWeight: '700', fontSize: 16, flexShrink: 1 },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e1f4ff',
  },
});
