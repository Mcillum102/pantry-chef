import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { timeFieldStyles, type TimeFieldProps } from '@/components/reminders/time-field-shared';
import { Colors } from '@/constants/theme';
import { formatTimeInput, TIME_PATTERN } from '@/data/time-input';

/** 原生端：直接输数字，自动补冒号（1930 → 19:30）；输完整才生效 */
export function TimeField({ value, onChange, emptyLabel }: TimeFieldProps) {
  const [text, setText] = useState(value ?? '');

  useEffect(() => {
    setText(value ?? '');
  }, [value]);

  const invalid = text.length > 0 && !TIME_PATTERN.test(text);

  return (
    <View style={[styles.pill, value ? styles.pillOn : null, invalid ? styles.pillError : null]}>
      <Ionicons name="time-outline" size={18} color={value ? Colors.light.primary : Colors.light.textSecondary} />
      <TextInput
        accessibilityLabel="时间"
        value={text}
        onChangeText={(raw) => {
          const next = formatTimeInput(raw);
          setText(next);
          if (next === '') onChange(null);
          else if (TIME_PATTERN.test(next)) onChange(next);
        }}
        placeholder={emptyLabel}
        placeholderTextColor={Colors.light.textSecondary}
        keyboardType="number-pad"
        maxLength={5}
        style={styles.input}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="清除时间" hitSlop={8} onPress={() => onChange(null)}>
          <Ionicons name="close-circle" size={18} color={Colors.light.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = timeFieldStyles;
