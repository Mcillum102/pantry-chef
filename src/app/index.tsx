import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppScreen, SectionHeader } from '@/components/app-screen';
import { CountUp } from '@/components/count-up';
import { GradientSurface } from '@/components/gradient-surface';
import { CalendarScreen } from '@/components/reminders/calendar-screen';
import { ChatComposer } from '@/components/reminders/chat-composer';
import { ReminderCalendar } from '@/components/reminders/reminder-calendar';
import { blankReminderDraft, ReminderEditor, type ReminderDraft } from '@/components/reminders/reminder-editor';
import { ReminderRow } from '@/components/reminders/reminder-row';
import { EventRow, UpcomingEvents } from '@/components/reminders/upcoming-events';
import { findKitchenMember, KITCHEN_MEMBERS } from '@/constants/members';
import { Colors, DisplayText, HeaderButton, Shadows } from '@/constants/theme';
import { useTasks } from '@/context/tasks-context';
import {
  addDays,
  dayLabel,
  fullDateLabel,
  isAssignedTo,
  isDone,
  isEvent,
  isSubtaskDone,
  isTask,
  otherMember,
  overdueOccurrences,
  recentMessages,
  remindersOn,
  showMessageMeta,
  timeAgo,
  toDateKey,
  upcomingEvents,
  type MemberId,
  type Reminder,
  type ReminderKind,
} from '@/data/reminders';

type Filter = 'all' | 'mine' | 'theirs';

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
/** 聊天框消息区的高度：大约 6~7 条气泡，超出在框里滚动 */
const CHAT_HEIGHT = 320;

/** 默认首页：今天要做的事 → 消息 → 接下来的日程 → 日历，两人共用；发现对方有事没做可以「催一下」 */
export default function RemindersScreen() {
  const insets = useSafeAreaInsets();
  const {
    reminders, completions, nudges, subtaskChecks, status, subtasksReady, schedulesReady, me,
    saveReminder, deleteReminder, setDone, setSubtaskDone, sendNudge, deleteMessages, unreadForMe, markRead,
  } = useTasks();
  const isFocused = useIsFocused();
  const markedRef = useRef(new Set<string>());
  const chatRef = useRef<ScrollView>(null);

  // 停在「提醒」页、App 在前台时，对方发来的消息算已读（对方那边显示「已读」，Tab 上的红点消失）
  useEffect(() => {
    if (!isFocused || typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    const ids = unreadForMe.map((n) => n.id).filter((id) => !markedRef.current.has(id));
    if (ids.length === 0) return;
    const timer = setTimeout(() => {
      ids.forEach((id) => markedRef.current.add(id)); // 每条只标一次，失败也不反复重试
      void markRead(ids);
    }, 1200);
    return () => clearTimeout(timer);
  }, [isFocused, markRead, unreadForMe]);
  const todayDate = new Date();
  const today = toDateKey(todayDate);
  const [selected, setSelected] = useState(today);
  const [filter, setFilter] = useState<Filter>('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ReminderDraft | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState({ year: todayDate.getFullYear(), index: todayDate.getMonth() });
  const [showDone, setShowDone] = useState(false);
  const [nudged, setNudged] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  // 点一下（或长按）消息 → 显示「设为提醒 / 删除」；「清空」要点两次才生效
  const [selectedMessage, setSelectedMessage] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const meMember = findKitchenMember(me);
  const other = findKitchenMember(otherMember(me));

  useEffect(() => {
    if (!confirmClear) return;
    const timer = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmClear]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const matchesFilter = (reminder: Reminder) =>
    filter === 'all' ? true : filter === 'mine' ? isAssignedTo(reminder, me) : isAssignedTo(reminder, otherMember(me));

  // 今天：待办（没做的在前、做完的收起来）+ 今天的日程 + 之前没做完的
  const todayAll = remindersOn(reminders, today);
  const todayTasks = todayAll.filter(isTask);
  const remainingToday = todayTasks.filter((r) => !isDone(completions, r.id, today));
  const remainingFor = (member: MemberId) => remainingToday.filter((r) => isAssignedTo(r, member)).length;
  const visibleTasks = todayTasks.filter(matchesFilter);
  const pendingTasks = visibleTasks.filter((r) => !isDone(completions, r.id, today));
  const doneTasks = visibleTasks.filter((r) => isDone(completions, r.id, today));
  const todayEvents = todayAll.filter(isEvent).filter(matchesFilter);
  const overdue = overdueOccurrences(reminders, completions, today).filter((o) => matchesFilter(o.reminder));

  // 选中的不是今天时，日历下面显示那天的安排
  const dayAll = remindersOn(reminders, selected).filter(matchesFilter);
  const messages = useMemo(() => recentMessages(nudges), [nudges]);
  // 今天的日程已经在最上面的卡片里，「接下来」从明天开始
  const upcoming = upcomingEvents(reminders, addDays(today, 1), 0);

  // 有新消息时聊天框自动滚到最下面
  const lastMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    const timer = setTimeout(() => chatRef.current?.scrollToEnd({ animated: false }), 60);
    return () => clearTimeout(timer);
  }, [lastMessageId]);

  function openNew(title = '', kind: ReminderKind = 'task', date = selected) {
    // 日程不会往过去加，选中的是过去的日子就从今天开始
    const dueDate = date < today ? today : date;
    setEditing(blankReminderDraft(dueDate, filter === 'theirs' ? otherMember(me) : filter === 'mine' ? me : 'both', title, kind));
    setEditorOpen(true);
  }

  async function sendMessage(message: string) {
    try {
      await sendNudge(message);
      return true;
    } catch {
      setToast('没发出去，请检查网络后再试');
      return false;
    }
  }

  function removeMessage(id: string) {
    setSelectedMessage(null);
    void run(() => deleteMessages([id]), '已删除');
  }

  function clearMessages() {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    setSelectedMessage(null);
    void run(() => deleteMessages('all'), '消息已清空');
  }

  function openEdit(reminder: Reminder) {
    setEditing({ ...reminder });
    setEditorOpen(true);
  }

  async function run(action: () => Promise<void>, success?: string) {
    try {
      await action();
      if (success) setToast(success);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      setToast(message === 'subtasks-not-installed'
        ? '子任务需要先升级数据库'
        : message === 'schedules-not-installed'
          ? '日程和提醒设置需要先升级数据库'
          : '没同步成功，请检查网络后再试');
    }
  }

  const subtaskProps = (reminder: Reminder, date: string) => ({
    isSubtaskDone: (subtaskId: string) => isSubtaskDone(subtaskChecks, reminder.id, subtaskId, date),
    onToggleSubtask: (subtaskId: string, done: boolean) => void run(() => setSubtaskDone(reminder, subtaskId, date, done)),
  });

  function nudge(reminder: Reminder) {
    setNudged((current) => [...current, reminder.id]);
    void run(() => sendNudge(`「${reminder.title}」还没做哦`, reminder.id), `已提醒${other?.name ?? '对方'}`);
  }

  const doneByFor = (reminder: Reminder, date: string) =>
    completions.find((c) => c.reminderId === reminder.id && c.occurrenceDate === date)?.doneBy;

  function taskRow(reminder: Reminder, date: string, overdueLabel?: string) {
    const done = isDone(completions, reminder.id, date);
    return (
      <ReminderRow
        key={`${reminder.id}-${date}`}
        reminder={reminder}
        done={done}
        doneBy={doneByFor(reminder, date)}
        overdueLabel={overdueLabel}
        canNudge={date <= today && isAssignedTo(reminder, otherMember(me))}
        nudged={nudged.includes(reminder.id)}
        onToggle={() => void run(() => setDone(reminder, date, !done))}
        onOpen={() => openEdit(reminder)}
        onNudge={() => nudge(reminder)}
        {...subtaskProps(reminder, date)}
      />
    );
  }

  /** 某一天的日程 + 待办（日历下方、全屏日历共用）；什么都没有时返回 null */
  function agendaFor(date: string) {
    const list = remindersOn(reminders, date).filter(matchesFilter);
    if (list.length === 0) return null;
    return (
      <View style={styles.listCard}>
        {list.filter(isEvent).map((reminder) => <EventRow key={reminder.id} reminder={reminder} onOpen={() => openEdit(reminder)} />)}
        {list.filter(isTask).map((reminder) => taskRow(reminder, date))}
      </View>
    );
  }

  function toggleFilter(member: MemberId) {
    const next: Filter = member === me ? 'mine' : 'theirs';
    setFilter((current) => (current === next ? 'all' : next));
  }

  const headline = todayTasks.length === 0 ? '件待办，轻松的一天 ☕️' : remainingToday.length === 0 ? '件待办，全部完成 🎉' : '件事还没做';
  const nothingToday = pendingTasks.length === 0 && doneTasks.length === 0 && todayEvents.length === 0 && overdue.length === 0;

  return (
    <>
      <AppScreen
        eyebrow={`提醒 · ${todayDate.getFullYear()}年`}
        title={(
          <Text style={[styles.dateTitle, DisplayText]} numberOfLines={1} accessibilityRole="header">
            {`${todayDate.getMonth() + 1}月${todayDate.getDate()}日`}
            <Text style={styles.dateWeekday}>{` ${WEEKDAY_NAMES[todayDate.getDay()]}`}</Text>
          </Text>
        )}
        action={(
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="新提醒"
            onPress={() => openNew('', 'task', today)}
            style={({ pressed }) => [HeaderButton.base, HeaderButton.primary, pressed && styles.pressed]}>
            <Ionicons name="add" size={26} color="#FFFFFF" />
          </Pressable>
        )}>
        {status === 'needs-setup' ? (
          <View style={styles.setupCard}>
            <Text style={styles.setupTitle}>🛠️ 还差一步：升级数据库</Text>
            <Text style={styles.setupText}>
              提醒需要在 Supabase 里执行一次 supabase/migrations/20261115000000_reminders_and_nudges.sql，执行后两台手机就能同步提醒和互相「催一下」。
            </Text>
          </View>
        ) : null}
        {status !== 'needs-setup' && !subtasksReady ? (
          <View style={styles.setupCard}>
            <Text style={styles.setupTitle}>🛠️ 子任务需要升级数据库</Text>
            <Text style={styles.setupText}>
              在 Supabase 里执行一次 supabase/migrations/20261116000000_reminder_subtasks.sql 后，就能给提醒添加子任务。其他功能不受影响。
            </Text>
          </View>
        ) : null}
        {status !== 'needs-setup' && !schedulesReady ? (
          <View style={styles.setupCard}>
            <Text style={styles.setupTitle}>🛠️ 日程需要升级数据库</Text>
            <Text style={styles.setupText}>
              在 Supabase 里执行一次 supabase/migrations/20261119000000_schedules.sql 后，就能添加日程、设置每年 / 工作日重复，并单独设置每件事要不要提醒。其他功能不受影响。
            </Text>
          </View>
        ) : null}

        {/* 今天：「还有几件没做」和要做的事放在一起 */}
        <View style={styles.todayCard}>
          <GradientSurface style={styles.hero}>
            <View style={styles.heroMain}>
              <CountUp style={styles.heroNumber} value={remainingToday.length} />
              <Text style={[styles.heroTitle, DisplayText]}>{headline}</Text>
            </View>
            <View style={styles.heroMembers}>
              {KITCHEN_MEMBERS.map((member) => {
                const on = filter !== 'all' && (filter === 'mine') === (member.id === me);
                return (
                  <Pressable
                    key={member.id}
                    accessibilityRole="button"
                    accessibilityLabel={on ? '显示全部' : `只看${member.name}的`}
                    accessibilityState={{ selected: on }}
                    onPress={() => toggleFilter(member.id)}
                    style={({ pressed }) => [styles.heroMember, on && styles.heroMemberOn, pressed && styles.pressed]}>
                    <Text style={styles.heroMemberEmoji}>{member.emoji}</Text>
                    <Text style={[styles.heroMemberName, on && styles.heroMemberTextOn]} numberOfLines={1}>{member.name}</Text>
                    <Text style={[styles.heroMemberCount, on && styles.heroMemberTextOn]}>{`还剩 ${remainingFor(member.id)}`}</Text>
                  </Pressable>
                );
              })}
            </View>
            {filter !== 'all' ? (
              <Text style={styles.filterHint}>{`只显示${filter === 'mine' ? meMember?.name ?? '我' : other?.name ?? '对方'}的 · 再点一下看全部`}</Text>
            ) : null}
          </GradientSurface>

          <View style={styles.todayBody}>
            {todayEvents.map((reminder) => <EventRow key={reminder.id} reminder={reminder} onOpen={() => openEdit(reminder)} />)}
            {overdue.length > 0 ? (
              <>
                <Text style={[styles.groupLabel, styles.groupLabelWarn]}>{`之前没做完 · ${overdue.length}`}</Text>
                {overdue.map(({ reminder, date }) => taskRow(reminder, date, dayLabel(date, today)))}
              </>
            ) : null}
            {overdue.length > 0 && pendingTasks.length > 0 ? <Text style={styles.groupLabel}>今天</Text> : null}
            {pendingTasks.map((reminder) => taskRow(reminder, today))}
            {doneTasks.length > 0 ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showDone }}
                  onPress={() => setShowDone((value) => !value)}
                  style={({ pressed }) => [styles.doneToggle, pressed && styles.pressed]}>
                  <Ionicons name="checkmark-done" size={16} color="#5E9A6F" />
                  <Text style={styles.doneToggleText}>{`已完成 ${doneTasks.length} 件`}</Text>
                  <Ionicons name={showDone ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.light.textSecondary} />
                </Pressable>
                {showDone ? doneTasks.map((reminder) => taskRow(reminder, today)) : null}
              </>
            ) : null}
            {nothingToday ? (
              <Text style={styles.todayEmpty}>今天没有安排，好好休息～</Text>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel="添加今天的待办" onPress={() => openNew('', 'task', today)} style={({ pressed }) => [styles.addRow, pressed && styles.pressed]}>
              <Ionicons name="add-circle" size={22} color={Colors.light.primary} />
              <Text style={styles.addRowText}>添加待办</Text>
            </Pressable>
          </View>
        </View>

        {/* 消息：固定大小的聊天框，输入栏在框里 */}
        <View style={styles.chatCard}>
          <View style={styles.chatHeader}>
            <View style={styles.chatTitleRow}>
              <Text style={styles.chatTitle}>{`和${other?.name ?? '对方'}的消息`}</Text>
              {unreadForMe.length > 0 ? <View style={styles.unreadDot} /> : null}
            </View>
            {messages.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={confirmClear ? '确定清空全部消息' : '清空全部消息'}
                hitSlop={8}
                onPress={clearMessages}
                style={({ pressed }) => [styles.clearMessages, confirmClear && styles.clearMessagesConfirm, pressed && styles.pressed]}>
                <Text style={[styles.clearMessagesText, confirmClear && styles.clearMessagesTextConfirm]}>
                  {confirmClear ? '确定清空？' : '清空'}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <ScrollView
            ref={chatRef}
            style={styles.chatScroll}
            contentContainerStyle={styles.chatContent}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => chatRef.current?.scrollToEnd({ animated: false })}>
            {messages.length === 0 ? (
              <View style={styles.chatEmpty}>
                <Text style={styles.chatEmptyEmoji}>💬</Text>
                <Text style={styles.messagesEmpty}>{`在下面输入，发给${other?.name ?? '对方'}；对方手机会马上收到。`}</Text>
              </View>
            ) : messages.map((n, index) => {
              const mine = n.fromMember === me;
              const isSelected = selectedMessage === n.id;
              const isLastMine = mine && !messages.slice(index + 1).some((m) => m.fromMember === me);
              const showMeta = isSelected || showMessageMeta(messages, index);
              return (
                <View key={n.id} style={[styles.bubbleRow, mine && styles.bubbleRowMine]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityHint="点一下显示设为提醒和删除"
                    onPress={() => setSelectedMessage((current) => (current === n.id ? null : n.id))}
                    onLongPress={() => setSelectedMessage(n.id)}
                    delayLongPress={350}
                    style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs, isSelected && styles.bubbleSelected]}>
                    <Text selectable={false} style={[styles.bubbleText, mine && styles.bubbleTextMine]}>{n.message}</Text>
                  </Pressable>
                  {isSelected ? (
                    <View style={[styles.bubbleActions, mine && styles.bubbleActionsMine]}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`把「${n.message}」设为提醒`}
                        hitSlop={6}
                        onPress={() => {
                          setSelectedMessage(null);
                          openNew(n.message.slice(0, 80), 'task', today);
                        }}
                        style={({ pressed }) => [styles.bubbleAction, pressed && styles.pressed]}>
                        <Ionicons name="alarm-outline" size={14} color={Colors.light.primary} />
                        <Text style={styles.bubbleActionText}>设为提醒</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`删除「${n.message}」`}
                        hitSlop={6}
                        onPress={() => removeMessage(n.id)}
                        style={({ pressed }) => [styles.bubbleAction, styles.bubbleActionDanger, pressed && styles.pressed]}>
                        <Ionicons name="trash-outline" size={14} color={Colors.light.danger} />
                        <Text style={[styles.bubbleActionText, styles.bubbleActionTextDanger]}>删除</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {showMeta ? (
                    <Text style={styles.bubbleMeta}>
                      {`${timeAgo(n.createdAt)}${isLastMine ? (n.readAt ? ' · 已读' : ' · 未读') : ''}`}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
          <ChatComposer
            placeholder={`发消息给${other?.name ?? '对方'}…`}
            onSend={sendMessage}
            onMakeReminder={(text) => openNew(text.slice(0, 80), 'task', today)}
          />
        </View>

        <UpcomingEvents
          items={upcoming}
          today={today}
          onOpen={({ reminder, date }) => {
            setSelected(date);
            openEdit(reminder);
          }}
          onAdd={() => openNew('', 'event', addDays(today, 1))}
        />

        <View style={styles.section}>
          <ReminderCalendar
            selected={selected}
            today={today}
            reminders={reminders}
            completions={completions}
            onSelect={setSelected}
            onOpenFull={(year, index) => {
              setCalendarMonth({ year, index });
              setCalendarOpen(true);
            }}
          />
          {selected !== today ? (
            <View style={styles.section}>
              <SectionHeader
                title={dayLabel(selected, today)}
                detail={['明天', '后天', '昨天'].includes(dayLabel(selected, today)) ? fullDateLabel(selected) : undefined}
              />
              {dayAll.length > 0 ? agendaFor(selected) : (
                <Text style={styles.dayEmpty}>这天还没有安排</Text>
              )}
              <Pressable accessibilityRole="button" onPress={() => openNew()} style={({ pressed }) => [styles.emptyButton, pressed && styles.pressed]}>
                <Ionicons name="add" size={18} color={Colors.light.primary} />
                <Text style={styles.emptyButtonText}>{`在${dayLabel(selected, today)}添加`}</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </AppScreen>

      <CalendarScreen
        visible={calendarOpen}
        initialYear={calendarMonth.year}
        initialMonthIndex={calendarMonth.index}
        selected={selected}
        today={today}
        reminders={reminders}
        completions={completions}
        onSelect={setSelected}
        onClose={() => setCalendarOpen(false)}
        onAdd={(date) => openNew('', 'task', date)}
        renderAgenda={agendaFor}
      />

      <ReminderEditor
        visible={editorOpen}
        initial={editing}
        today={today}
        defaultAssignee="both"
        subtasksEnabled={subtasksReady}
        schedulesEnabled={schedulesReady}
        onClose={() => setEditorOpen(false)}
        onSave={(draft) => {
          setEditorOpen(false);
          setSelected(draft.dueDate);
          void run(() => saveReminder(draft), draft.id ? '已保存' : draft.kind === 'event' ? '已添加日程' : '已添加待办');
        }}
        onDelete={(id) => {
          setEditorOpen(false);
          void run(() => deleteReminder(id), '已删除');
        }}
      />

      {toast ? (
        <View pointerEvents="none" style={[styles.toast, { top: Math.max(insets.top, 10) + 10 }]}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  dateTitle: { color: Colors.light.text, fontSize: 38, lineHeight: 46, fontWeight: '700' },
  dateWeekday: { color: Colors.light.primary, fontSize: 26, fontWeight: '600' },
  setupCard: { gap: 6, padding: 16, borderRadius: 22, backgroundColor: '#FFF6E6', borderWidth: 1, borderColor: '#F1DDB5' },
  setupTitle: { color: Colors.light.text, fontSize: 15, fontWeight: '600' },
  setupText: { color: '#7A5A22', fontSize: 13, lineHeight: 19 },
  todayCard: { overflow: 'hidden', borderRadius: 30, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border, boxShadow: Shadows.raised },
  hero: { gap: 12, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16 },
  heroMain: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 },
  heroNumber: { color: '#FFFFFF', fontSize: 48, lineHeight: 54, fontWeight: '600', letterSpacing: -1 },
  heroTitle: { color: '#FFFFFF', fontSize: 20 },
  heroMembers: { flexDirection: 'row', gap: 10 },
  heroMember: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255, 255, 255, 0.13)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.14)' },
  heroMemberOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  heroMemberEmoji: { fontSize: 18 },
  heroMemberName: { flex: 1, color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  heroMemberCount: { color: '#CFE6D7', fontSize: 13, fontWeight: '500' },
  heroMemberTextOn: { color: Colors.light.primary },
  filterHint: { color: '#DDEEE3', fontSize: 12 },
  todayBody: { paddingBottom: 4 },
  groupLabel: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, color: Colors.light.textSecondary, fontSize: 12, fontWeight: '600', letterSpacing: 0.3 },
  groupLabelWarn: { color: Colors.light.danger },
  doneToggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16 },
  doneToggleText: { flex: 1, color: Colors.light.textSecondary, fontSize: 14, fontWeight: '500' },
  todayEmpty: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6, color: Colors.light.textSecondary, fontSize: 14 },
  addRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  addRowText: { color: Colors.light.primary, fontSize: 15, fontWeight: '600' },
  chatCard: { gap: 10, padding: 12, borderRadius: 28, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border, boxShadow: Shadows.card },
  chatHeader: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6 },
  chatTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chatTitle: { color: Colors.light.text, fontSize: 17, fontWeight: '600' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.light.danger },
  chatScroll: { height: CHAT_HEIGHT, borderRadius: 20, backgroundColor: '#F7F6F1' },
  chatContent: { flexGrow: 1, justifyContent: 'flex-end', gap: 6, padding: 12 },
  chatEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  chatEmptyEmoji: { fontSize: 32 },
  messagesEmpty: { color: Colors.light.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  bubbleRow: { alignItems: 'flex-start', gap: 3 },
  bubbleRowMine: { alignItems: 'flex-end' },
  bubble: { maxWidth: '80%', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18 },
  bubbleMine: { backgroundColor: Colors.light.primary, borderBottomRightRadius: 6 },
  bubbleTheirs: { backgroundColor: Colors.light.surface, borderBottomLeftRadius: 6, borderWidth: 1, borderColor: Colors.light.border },
  bubbleText: { color: Colors.light.text, fontSize: 15, lineHeight: 21 },
  bubbleTextMine: { color: '#FFFFFF' },
  bubbleSelected: { opacity: 0.72 },
  bubbleMeta: { paddingHorizontal: 4, color: '#8C9289', fontSize: 11 },
  bubbleActions: { flexDirection: 'row', gap: 8 },
  bubbleActionsMine: { flexDirection: 'row-reverse' },
  bubbleAction: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, borderRadius: 15, backgroundColor: Colors.light.primarySoft },
  bubbleActionDanger: { backgroundColor: Colors.light.dangerSoft },
  bubbleActionText: { color: Colors.light.primary, fontSize: 12, fontWeight: '600' },
  bubbleActionTextDanger: { color: Colors.light.danger },
  clearMessages: { minHeight: 28, paddingHorizontal: 10, borderRadius: 14, justifyContent: 'center' },
  clearMessagesConfirm: { backgroundColor: Colors.light.dangerSoft },
  clearMessagesText: { color: Colors.light.textSecondary, fontSize: 13, fontWeight: '600' },
  clearMessagesTextConfirm: { color: Colors.light.danger },
  section: { gap: 12 },
  listCard: { overflow: 'hidden', borderRadius: 24, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border, boxShadow: Shadows.card },
  dayEmpty: { paddingHorizontal: 4, color: Colors.light.textSecondary, fontSize: 14 },
  emptyButton: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 16, borderRadius: 22, backgroundColor: Colors.light.primarySoft },
  emptyButtonText: { color: Colors.light.primary, fontSize: 14, fontWeight: '600' },
  toast: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 18, paddingVertical: 12, borderRadius: 18, backgroundColor: '#1E2420', boxShadow: '0 10px 30px rgba(0, 0, 0, 0.22)' },
  toastText: { color: '#FFFFFF', fontSize: 14, fontWeight: '500' },
});
