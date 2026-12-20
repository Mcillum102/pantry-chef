// 记账页面里几个弹窗共用的小零件
import { Ionicons } from '@expo/vector-icons';
import type { PropsWithChildren, ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GradientSurface } from '@/components/gradient-surface';
import { KeyboardAware } from '@/components/keyboard-aware';
import { Colors, Shadows } from '@/constants/theme';

/** 全屏弹窗：顶栏（关闭 + 标题 + 右侧操作）、可滚动内容、底部主按钮 */
export function LedgerSheet({
  visible, title, onClose, right, footer, children,
}: PropsWithChildren<{ visible: boolean; title: string; onClose: () => void; right?: ReactNode; footer?: ReactNode }>) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <KeyboardAware style={styles.page}>
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭" hitSlop={6} onPress={onClose} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
            <Ionicons name="close" size={22} color={Colors.light.text} />
          </Pressable>
          <Text style={styles.heading}>{title}</Text>
          {right ?? <View style={styles.spacer} />}
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>{footer}</View> : null}
      </KeyboardAware>
    </Modal>
  );
}

export function PrimaryButton({ label, onPress, disabled, busy }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled || busy} onPress={onPress} style={({ pressed }) => [styles.saveWrap, (disabled || busy) && styles.disabled, pressed && styles.pressed]}>
      <GradientSurface style={styles.save}>
        <Text style={styles.saveText}>{busy ? '处理中…' : label}</Text>
      </GradientSurface>
    </Pressable>
  );
}

export function Field({ label, children }: PropsWithChildren<{ label: string }>) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

export function Card({ children }: PropsWithChildren) {
  return <View style={styles.card}>{children}</View>;
}

export function Chip({ label, on, onPress, danger }: { label: string; on?: boolean; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: Boolean(on) }} onPress={onPress} style={({ pressed }) => [styles.chip, on && styles.chipOn, danger && styles.chipDanger, pressed && styles.pressed]}>
      <Text style={[styles.chipText, on && styles.chipTextOn, danger && styles.chipTextDanger]}>{label}</Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: readonly { id: T; label: string }[]; onChange: (id: T) => void }) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => (
        <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected: value === option.id }} onPress={() => onChange(option.id)} style={[styles.segment, value === option.id && styles.segmentOn]}>
          <Text style={[styles.segmentText, value === option.id && styles.segmentTextOn]}>{option.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export const ledgerStyles = StyleSheet.create({
  input: { minHeight: 48, outlineWidth: 0, paddingHorizontal: 14, borderRadius: 14, backgroundColor: Colors.light.background, color: Colors.light.text, fontSize: 16, borderWidth: 1, borderColor: Colors.light.border },
  hint: { color: Colors.light.textSecondary, fontSize: 13, lineHeight: 18 },
  error: { color: Colors.light.danger, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
});

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.light.background },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: Colors.light.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.light.border },
  heading: { flex: 1, color: Colors.light.text, fontSize: 18, fontWeight: '600', textAlign: 'center' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: Colors.light.surface },
  spacer: { width: 44, height: 44 },
  scroll: { flex: 1 },
  content: { width: '100%', maxWidth: 600, alignSelf: 'center', gap: 18, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 28 },
  card: { gap: 12, padding: 14, borderRadius: 20, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border },
  field: { gap: 8 },
  fieldLabel: { paddingHorizontal: 4, color: Colors.light.textSecondary, fontSize: 13, fontWeight: '600' },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, backgroundColor: Colors.light.background, borderWidth: 1, borderColor: Colors.light.border },
  chipOn: { backgroundColor: Colors.light.primary, borderColor: Colors.light.primary },
  chipDanger: { backgroundColor: Colors.light.dangerSoft, borderColor: Colors.light.dangerSoft },
  chipText: { color: Colors.light.text, fontSize: 14, fontWeight: '500' },
  chipTextOn: { color: '#FFFFFF', fontWeight: '600' },
  chipTextDanger: { color: Colors.light.danger },
  segmented: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 18, backgroundColor: Colors.light.backgroundElement },
  segment: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 14 },
  segmentOn: { backgroundColor: Colors.light.surface, boxShadow: Shadows.card },
  segmentText: { color: Colors.light.textSecondary, fontSize: 14, fontWeight: '500' },
  segmentTextOn: { color: Colors.light.primary, fontWeight: '600' },
  footer: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: Colors.light.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.light.border },
  saveWrap: { width: '100%', maxWidth: 600, alignSelf: 'center', borderRadius: 18, boxShadow: Shadows.glow },
  save: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
  saveText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
});
