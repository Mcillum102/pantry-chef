import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Colors } from '@/constants/theme';

/**
 * 聊天框底部的输入栏：直接打字发给对方；点左边的闹钟把这句话记成提醒。
 * 放在消息框里面，跟着页面一起滚动，不再悬浮挡住内容。
 */
export function ChatComposer({
  placeholder,
  onSend,
  onMakeReminder,
}: {
  placeholder: string;
  onSend: (message: string) => Promise<boolean>;
  /** 用输入框里的文字新建提醒（文字为空时打开空白的新提醒） */
  onMakeReminder: (text: string) => void;
}) {
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const canSend = message.trim().length > 0 && !sending;

  async function send() {
    if (!canSend) return;
    setSending(true);
    const ok = await onSend(message.trim());
    setSending(false);
    if (ok) setMessage('');
  }

  return (
    <View style={styles.bar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={message.trim() ? `把「${message.trim()}」设为提醒` : '新提醒'}
        hitSlop={4}
        onPress={() => {
          onMakeReminder(message.trim());
          setMessage('');
        }}
        style={({ pressed }) => [styles.reminderButton, pressed && styles.pressed]}>
        <Ionicons name="alarm-outline" size={21} color={Colors.light.primary} />
      </Pressable>
      <TextInput
        accessibilityLabel="输入消息"
        value={message}
        onChangeText={setMessage}
        placeholder={placeholder}
        placeholderTextColor="#9AA097"
        maxLength={200}
        returnKeyType="send"
        enterKeyHint="send"
        blurOnSubmit={false}
        onSubmitEditing={() => void send()}
        style={styles.input}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="发送"
        disabled={!canSend}
        onPress={() => void send()}
        style={({ pressed }) => [styles.sendButton, !canSend && styles.sendDisabled, pressed && styles.pressed]}>
        <Ionicons name="arrow-up" size={20} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 5,
    borderRadius: 26,
    backgroundColor: Colors.light.background,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  reminderButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: Colors.light.primarySoft },
  input: { flex: 1, minWidth: 0, outlineWidth: 0, minHeight: 40, paddingHorizontal: 6, color: Colors.light.text, fontSize: 16 },
  sendButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: Colors.light.primary },
  sendDisabled: { backgroundColor: '#C9CEC7' },
  pressed: { opacity: 0.75, transform: [{ scale: 0.96 }] },
});
