import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GradientSurface } from '@/components/gradient-surface';
import { KeyboardAware } from '@/components/keyboard-aware';
import { DatePicker } from '@/components/reminders/date-picker';
import { TimeField } from '@/components/reminders/time-field';
import { KITCHEN_MEMBERS } from '@/constants/members';
import { Colors, Shadows } from '@/constants/theme';
import {
  addDays,
  cleanSubtasks,
  dayLabel,
  defaultRemindBefore,
  fitRemindBefore,
  fullDateLabel,
  REMIND_OPTIONS_ALL_DAY,
  REMIND_OPTIONS_TIMED,
  remindLabel,
  REPEAT_LABELS,
  type Reminder,
  type ReminderAssignee,
  type ReminderKind,
  type ReminderRepeat,
} from '@/data/reminders';
import { newId } from '@/services/reminders-api';

const TASK_EMOJIS = ['📌', '🗑️', '🧺', '🛒', '🧹', '🍳', '💧', '🌿', '💊', '🐱', '📦', '💡'] as const;
const EVENT_EMOJIS = ['📅', '🎤', '🎬', '🎂', '✈️', '🏥', '🍽️', '💼', '🎉', '⚽️', '💍', '🎫'] as const;
const QUICK_DAYS = [['今天', 0], ['明天', 1], ['后天', 2], ['下周', 7]] as const;

export type ReminderDraft = Omit<Reminder, 'id' | 'createdBy'> & { id?: string };

export function blankReminderDraft(dueDate: string, assignee: ReminderAssignee, title = '', kind: ReminderKind = 'task'): ReminderDraft {
  return {
    kind, title, emoji: kind === 'event' ? '📅' : '📌', notes: '', subtasks: [], dueDate, dueTime: null, repeat: 'none', assignee,
    remindBefore: defaultRemindBefore(kind, null),
  };
}

/**
 * 新建 / 编辑提醒（全屏）。顶部切换「待办 / 日程」，日期和时间并排一起填，
 * 提醒、重复、谁来做、图标、备注全部直接显示，不用再点「更多选项」。
 */
export function ReminderEditor({
  visible,
  initial,
  today,
  defaultAssignee,
  subtasksEnabled = true,
  schedulesEnabled = true,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  initial: ReminderDraft | null;
  today: string;
  defaultAssignee: ReminderAssignee;
  /** 云端还没升级数据库时，子任务暂时不能保存 */
  subtasksEnabled?: boolean;
  /** 云端还没升级数据库时，日程和单独的提醒设置暂时不能保存 */
  schedulesEnabled?: boolean;
  onClose: () => void;
  onSave: (draft: ReminderDraft) => void;
  onDelete?: (id: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<ReminderDraft>(() => initial ?? blankReminderDraft(today, defaultAssignee));
  const [newSubtask, setNewSubtask] = useState('');
  const [pickingDate, setPickingDate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // 用户自己选过「提醒」之后，改时间 / 改类型就不再自动换默认值
  const [remindTouched, setRemindTouched] = useState(false);
  const subtaskInputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!visible) return;
    const next = initial ?? blankReminderDraft(today, defaultAssignee);
    setDraft({ ...next, subtasks: next.subtasks ?? [] });
    setNewSubtask('');
    setConfirmDelete(false);
    setRemindTouched(Boolean(next.id));
    setPickingDate(false);
  }, [defaultAssignee, initial, today, visible]);

  const editing = Boolean(draft.id);
  const isEvent = draft.kind === 'event';
  const canSave = draft.title.trim().length > 0;
  const update = (patch: Partial<ReminderDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const emojis: readonly string[] = isEvent ? EVENT_EMOJIS : TASK_EMOJIS;
  const remindOptions = draft.dueTime ? REMIND_OPTIONS_TIMED : REMIND_OPTIONS_ALL_DAY;
  const relative = dayLabel(draft.dueDate, today);
  const fullDate = fullDateLabel(draft.dueDate);
  const isRelative = ['今天', '明天', '后天', '昨天'].includes(relative);

  function setTime(dueTime: string | null) {
    setDraft((current) => ({
      ...current,
      dueTime,
      remindBefore: remindTouched ? fitRemindBefore(current.remindBefore, Boolean(dueTime)) : defaultRemindBefore(current.kind, dueTime),
    }));
  }

  function setKind(kind: ReminderKind) {
    setDraft((current) => ({
      ...current,
      kind,
      // 还是默认图标时跟着换；用户自己选过的保留
      emoji: current.emoji === '📌' || current.emoji === '📅' ? (kind === 'event' ? '📅' : '📌') : current.emoji,
      remindBefore: remindTouched ? current.remindBefore : defaultRemindBefore(kind, current.dueTime),
    }));
  }

  function addSubtask() {
    const title = newSubtask.trim();
    if (!title) return;
    update({ subtasks: [...draft.subtasks, { id: newId(), title }] });
    setNewSubtask('');
    subtaskInputRef.current?.focus();
  }

  function save() {
    if (!canSave) return;
    const pending = !isEvent && newSubtask.trim() ? [...draft.subtasks, { id: newId(), title: newSubtask.trim() }] : draft.subtasks;
    onSave({ ...draft, title: draft.title.trim(), notes: draft.notes.trim(), subtasks: isEvent ? [] : cleanSubtasks(pending) });
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <KeyboardAware style={styles.page}>
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭" hitSlop={6} onPress={onClose} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
            <Ionicons name="close" size={22} color={Colors.light.text} />
          </Pressable>
          <Text style={styles.heading}>{editing ? (isEvent ? '编辑日程' : '编辑待办') : (isEvent ? '新日程' : '新待办')}</Text>
          {editing && onDelete ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={confirmDelete ? '确定删除' : (isEvent ? '删除这个日程' : '删除这条待办')}
              hitSlop={6}
              onPress={() => (confirmDelete ? draft.id && onDelete(draft.id) : setConfirmDelete(true))}
              style={({ pressed }) => [styles.deleteButton, confirmDelete && styles.deleteButtonConfirm, pressed && styles.pressed]}>
              <Ionicons name="trash-outline" size={18} color={confirmDelete ? '#FFFFFF' : Colors.light.danger} />
              {confirmDelete ? <Text style={styles.deleteConfirmText}>确定删除</Text> : null}
            </Pressable>
          ) : <View style={styles.spacer} />}
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Segmented
            options={[{ key: 'task' as ReminderKind, label: '✅ 待办' }, { key: 'event' as ReminderKind, label: '📅 日程' }]}
            value={draft.kind}
            onChange={setKind}
          />
          {isEvent && !schedulesEnabled ? (
            <Text style={styles.hint}>日程需要先升级数据库（见首页提示）。</Text>
          ) : null}

          <View style={styles.card}>
            <View style={styles.titleInputRow}>
              <Text style={styles.titleEmoji}>{draft.emoji}</Text>
              <TextInput
                accessibilityLabel={isEvent ? '日程内容' : '待办内容'}
                autoFocus={!editing && !draft.title}
                value={draft.title}
                onChangeText={(title) => update({ title })}
                placeholder={isEvent ? '什么安排？比如：周杰伦演唱会' : '要做什么？比如：倒垃圾'}
                placeholderTextColor="#A2A79F"
                maxLength={80}
                returnKeyType="done"
                style={styles.titleInput}
              />
            </View>

            {/* 子任务（只有待办有） */}
            {!isEvent ? <View style={styles.subtasks}>
              {draft.subtasks.map((subtask, index) => (
                <View key={subtask.id} style={styles.subtaskRow}>
                  <View style={styles.subtaskDot} />
                  <TextInput
                    accessibilityLabel={`子任务 ${index + 1}`}
                    value={subtask.title}
                    onChangeText={(title) => update({ subtasks: draft.subtasks.map((s) => (s.id === subtask.id ? { ...s, title } : s)) })}
                    maxLength={80}
                    style={styles.subtaskInput}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`删除子任务：${subtask.title}`}
                    hitSlop={8}
                    onPress={() => update({ subtasks: draft.subtasks.filter((s) => s.id !== subtask.id) })}
                    style={styles.subtaskRemove}>
                    <Ionicons name="close" size={16} color={Colors.light.textSecondary} />
                  </Pressable>
                </View>
              ))}
              {subtasksEnabled ? (
                draft.subtasks.length < 20 ? (
                  <View style={[styles.subtaskRow, styles.subtaskRowLast]}>
                    <Ionicons name="add" size={18} color={Colors.light.primary} />
                    <TextInput
                      ref={subtaskInputRef}
                      accessibilityLabel="添加子任务"
                      value={newSubtask}
                      onChangeText={setNewSubtask}
                      onSubmitEditing={addSubtask}
                      blurOnSubmit={false}
                      placeholder="添加子任务（可选）"
                      placeholderTextColor="#A2A79F"
                      maxLength={80}
                      returnKeyType="done"
                      style={styles.subtaskInput}
                    />
                    {newSubtask.trim() ? (
                      <Pressable accessibilityRole="button" accessibilityLabel="添加这个子任务" hitSlop={8} onPress={addSubtask} style={styles.subtaskAdd}>
                        <Text style={styles.subtaskAddText}>添加</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null
              ) : (
                <Text style={styles.hint}>子任务需要先升级数据库（见首页提示）。</Text>
              )}
            </View> : null}
          </View>

          <Field label="日期和时间">
            <View style={styles.whenRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`日期：${fullDate}，点一下${pickingDate ? '收起' : '打开'}日历`}
                onPress={() => setPickingDate((value) => !value)}
                style={({ pressed }) => [styles.datePill, pickingDate && styles.datePillOn, pressed && styles.pressed]}>
                <Ionicons name="calendar-outline" size={18} color={Colors.light.primary} />
                <View style={styles.datePillBody}>
                  <Text style={styles.datePillMain} numberOfLines={1}>{isRelative ? relative : fullDate}</Text>
                  {isRelative ? <Text style={styles.datePillSub} numberOfLines={1}>{fullDate}</Text> : null}
                </View>
              </Pressable>
              <TimeField value={draft.dueTime} onChange={setTime} emptyLabel={isEvent ? '全天' : '不定时'} />
            </View>
            <View style={styles.chips}>
              {QUICK_DAYS.map(([label, offset]) => {
                const value = addDays(today, offset);
                return <Chip key={label} label={label} selected={draft.dueDate === value} onPress={() => { setPickingDate(false); update({ dueDate: value }); }} />;
              })}
            </View>
            {pickingDate ? (
              <DatePicker
                value={draft.dueDate}
                today={today}
                onChange={(dueDate) => {
                  update({ dueDate });
                  setPickingDate(false);
                }}
              />
            ) : null}
          </Field>

          <Field label="提醒我">
            <View style={styles.chips}>
              {remindOptions.map((minutes) => (
                <Chip
                  key={String(minutes)}
                  label={remindLabel(minutes, Boolean(draft.dueTime))}
                  selected={draft.remindBefore === minutes}
                  onPress={() => { setRemindTouched(true); update({ remindBefore: minutes }); }}
                />
              ))}
            </View>
            {draft.remindBefore !== null ? (
              <Text style={styles.hint}>{`会推送到${draft.assignee === 'both' ? '两个人' : KITCHEN_MEMBERS.find((m) => m.id === draft.assignee)?.name ?? ''}的手机（需要在「我的」里开启通知）。`}</Text>
            ) : null}
          </Field>

          <Field label="重复">
            <View style={styles.chips}>
              {(Object.keys(REPEAT_LABELS) as ReminderRepeat[]).map((key) => (
                <Chip key={key} label={REPEAT_LABELS[key]} selected={draft.repeat === key} onPress={() => update({ repeat: key })} />
              ))}
            </View>
          </Field>

          <Field label={isEvent ? '谁的日程' : '谁来做'}>
            <Segmented
              options={[
                ...KITCHEN_MEMBERS.map((member) => ({ key: member.id as ReminderAssignee, label: `${member.emoji} ${member.name}` })),
                { key: 'both' as ReminderAssignee, label: '👫 一起' },
              ]}
              value={draft.assignee}
              onChange={(assignee) => update({ assignee })}
            />
          </Field>

          <Field label="图标">
            <View style={styles.emojiRow}>
              {emojis.map((emoji) => (
                <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={`图标 ${emoji}`} accessibilityState={{ selected: draft.emoji === emoji }} onPress={() => update({ emoji })} style={[styles.emojiChip, draft.emoji === emoji && styles.emojiChipOn]}>
                  <Text style={styles.emojiText}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
          </Field>

          <Field label="备注">
            <TextInput
              accessibilityLabel="备注"
              value={draft.notes}
              onChangeText={(notes) => update({ notes })}
              placeholder={isEvent ? '比如：在哪儿、带什么、票在谁那' : '比如：可回收的周三收'}
              placeholderTextColor="#A2A79F"
              multiline
              style={styles.notes}
            />
          </Field>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
          <Pressable accessibilityRole="button" disabled={!canSave} onPress={save} style={({ pressed }) => [styles.saveWrap, !canSave && styles.disabled, pressed && styles.pressed]}>
            <GradientSurface sheen={canSave} style={styles.save}>
              <Text style={styles.saveText}>{editing ? '保存' : isEvent ? '添加日程' : '添加待办'}</Text>
            </GradientSurface>
          </Pressable>
        </View>
      </KeyboardAware>
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.card, styles.fieldCard]}>{children}</View>
    </View>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.chip, selected && styles.chipOn]}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Segmented<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const selected = option.key === value;
        return (
          <Pressable key={option.key} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onChange(option.key)} style={[styles.segment, selected && styles.segmentOn]}>
            <Text style={[styles.segmentText, selected && styles.segmentTextOn]} numberOfLines={1}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.light.background },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: Colors.light.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.light.border },
  heading: { flex: 1, color: Colors.light.text, fontSize: 18, fontWeight: '600', textAlign: 'center' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: Colors.light.surface },
  spacer: { width: 44, height: 44 },
  deleteButton: { minWidth: 44, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12, borderRadius: 22, backgroundColor: Colors.light.dangerSoft },
  deleteButtonConfirm: { backgroundColor: Colors.light.danger },
  deleteConfirmText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  scroll: { flex: 1 },
  content: { width: '100%', maxWidth: 600, alignSelf: 'center', gap: 20, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 28 },
  card: { borderRadius: 20, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border },
  fieldCard: { gap: 12, padding: 14 },
  titleInputRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  titleEmoji: { fontSize: 24 },
  titleInput: { flex: 1, minWidth: 0, outlineWidth: 0, minHeight: 56, color: Colors.light.text, fontSize: 18, fontWeight: '500' },
  subtasks: { paddingLeft: 16, paddingRight: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.light.border },
  subtaskRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.light.border },
  subtaskRowLast: { borderBottomWidth: 0 },
  subtaskDot: { width: 8, height: 8, marginHorizontal: 5, borderRadius: 4, borderWidth: 1.5, borderColor: Colors.light.textSecondary },
  subtaskInput: { flex: 1, minWidth: 0, outlineWidth: 0, minHeight: 44, color: Colors.light.text, fontSize: 16 },
  subtaskRemove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  subtaskAdd: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 16, backgroundColor: Colors.light.primarySoft },
  subtaskAddText: { color: Colors.light.primary, fontSize: 14, fontWeight: '600' },
  hint: { color: Colors.light.textSecondary, fontSize: 13, lineHeight: 18 },
  field: { gap: 8 },
  fieldLabel: { paddingHorizontal: 4, color: Colors.light.textSecondary, fontSize: 13, fontWeight: '600' },
  whenRow: { flexDirection: 'row', gap: 10 },
  datePill: { flex: 1.25, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 16, backgroundColor: Colors.light.primarySoft, borderWidth: 1, borderColor: '#BFDCCB' },
  datePillOn: { borderColor: Colors.light.primary, borderWidth: 1.5 },
  datePillBody: { flex: 1, minWidth: 0 },
  datePillMain: { color: Colors.light.text, fontSize: 16, fontWeight: '600' },
  datePillSub: { color: Colors.light.textSecondary, fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, backgroundColor: Colors.light.background, borderWidth: 1, borderColor: Colors.light.border },
  chipOn: { backgroundColor: Colors.light.primary, borderColor: Colors.light.primary },
  chipText: { color: Colors.light.text, fontSize: 14, fontWeight: '500' },
  chipTextOn: { color: '#FFFFFF', fontWeight: '600' },
  segmented: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 18, backgroundColor: Colors.light.backgroundElement },
  segment: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 14 },
  segmentOn: { backgroundColor: Colors.light.surface, boxShadow: Shadows.card },
  segmentText: { color: Colors.light.textSecondary, fontSize: 14, fontWeight: '500' },
  segmentTextOn: { color: Colors.light.primary, fontWeight: '600' },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  emojiChip: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: Colors.light.background },
  emojiChipOn: { backgroundColor: Colors.light.primarySoft, borderWidth: 1.5, borderColor: Colors.light.primary },
  emojiText: { fontSize: 21 },
  notes: { outlineWidth: 0, minHeight: 80, padding: 12, borderRadius: 14, backgroundColor: Colors.light.background, color: Colors.light.text, fontSize: 16, textAlignVertical: 'top' },
  footer: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: Colors.light.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.light.border },
  saveWrap: { width: '100%', maxWidth: 600, alignSelf: 'center', borderRadius: 18, boxShadow: Shadows.glow },
  save: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
  saveText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
});
