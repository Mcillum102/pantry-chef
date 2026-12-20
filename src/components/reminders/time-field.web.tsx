import { Ionicons } from '@expo/vector-icons';
import { createElement } from 'react';
import { Pressable, Text, View } from 'react-native';

import { timeFieldStyles as styles, type TimeFieldProps } from '@/components/reminders/time-field-shared';
import { Colors } from '@/constants/theme';
import { TIME_PATTERN } from '@/data/time-input';

/**
 * 网页（iPhone 主屏幕 App）：在胶囊上盖一个透明的 <input type="time">，
 * 点一下直接弹出系统的时间滚轮，想选几点几分都行，不用预设时间。
 */
export function TimeField({ value, onChange, emptyLabel }: TimeFieldProps) {
  return (
    <View style={[styles.pill, value ? styles.pillOn : null]}>
      <Ionicons name="time-outline" size={18} color={value ? Colors.light.primary : Colors.light.textSecondary} />
      <Text style={[styles.input, { lineHeight: 48 }, !value && { color: Colors.light.textSecondary, fontWeight: '500' }]} numberOfLines={1}>
        {value ?? emptyLabel}
      </Text>
      {createElement('input', {
        type: 'time',
        'aria-label': '时间',
        value: value ?? '',
        onChange: (event: { currentTarget: HTMLInputElement }) => {
          const next = event.currentTarget.value;
          if (!next) onChange(null);
          else if (TIME_PATTERN.test(next)) onChange(next);
        },
        onClick: (event: { currentTarget: HTMLInputElement }) => {
          // 桌面浏览器点了不一定弹出选择器，主动打开一下
          try {
            event.currentTarget.showPicker?.();
          } catch {
            // 部分浏览器不支持，忽略
          }
        },
        style: {
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          opacity: 0.011,
          color: 'transparent',
          background: 'transparent',
          border: 0,
          margin: 0,
          padding: 0,
          fontSize: 16, // ≥16px 避免 iOS 聚焦时放大页面
          cursor: 'pointer',
        },
      })}
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="清除时间" hitSlop={8} onPress={() => onChange(null)} style={{ zIndex: 1 }}>
          <Ionicons name="close-circle" size={18} color={Colors.light.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}
