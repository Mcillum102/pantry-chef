import { StyleSheet } from 'react-native';

import { Colors } from '@/constants/theme';

export type TimeFieldProps = {
  /** HH:MM，null 表示没设时间 */
  value: string | null;
  onChange: (value: string | null) => void;
  /** 没设时间时显示的文字，比如「全天」「不定时」 */
  emptyLabel: string;
};

// time-field.tsx（原生）和 time-field.web.tsx 共用。不能放在 time-field.tsx 里：
// 网页端 import「time-field」会解析成 .web.tsx 自己。
export const timeFieldStyles = StyleSheet.create({
  pill: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 16, backgroundColor: Colors.light.background, borderWidth: 1, borderColor: Colors.light.border },
  pillOn: { backgroundColor: Colors.light.primarySoft, borderColor: '#BFDCCB' },
  pillError: { borderColor: Colors.light.danger },
  input: { flex: 1, minWidth: 0, outlineWidth: 0, minHeight: 48, color: Colors.light.text, fontSize: 17, fontWeight: '600' },
});
