import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
  SettingsSelectRow,
  SettingsSliderRow,
  SettingsSwitchRow,
  type SelectOption,
} from '@/components/settings/settings-primitives'
import { usePeepochat } from '@/context/peepochat-context'
import {
  LIVE_MESSAGES_PER_CHANNEL_MAX,
  LIVE_MESSAGES_PER_CHANNEL_MIN,
  type ChatConfig,
} from '@/lib/peepochat/config'

const DELETED_OPTIONS: SelectOption<ChatConfig['deletedMessagesBehavior']>[] = [
  { value: 'strikethrough', label: 'Strikethrough', description: 'Keep the message, crossed out.' },
  { value: 'show-on-hover', label: 'Tap to show', description: 'Hide the text until you tap it.' },
  { value: 'remove', label: 'Hidden', description: 'Remove the message from chat.' },
]

const GIF_OPTIONS: SelectOption<ChatConfig['gifMessageAppearance']>[] = [
  { value: 'display', label: 'Display GIFs in chat' },
  { value: 'links', label: 'Only show GIF links' },
  { value: 'disabled', label: 'Hide GIFs' },
]

const CHAT_MODES_OPTIONS: SelectOption<ChatConfig['chatModesVisibility']>[] = [
  { value: 'when-permitted', label: 'When you can change them' },
  { value: 'always', label: 'Always' },
  { value: 'hidden', label: 'Hidden' },
]

const SWIPE_LEFT_OPTIONS: SelectOption<ChatConfig['swipeLeftAction']>[] = [
  {
    value: 'reply',
    label: 'Reply to message',
    description: 'Swipe a message to the left to reply to it.',
  },
  {
    value: 'notifications',
    label: 'Open notifications',
    description: 'Swipe left anywhere in chat to open the notification center.',
  },
  { value: 'none', label: 'Nothing', description: 'Swiping left does nothing.' },
]

type QuickAction = keyof ChatConfig['messageQuickActions']

const QUICK_ACTIONS: { key: QuickAction; title: string; description?: string }[] = [
  { key: 'copyEnabled', title: 'Copy message' },
  { key: 'replyEnabled', title: 'Reply' },
  { key: 'deleteEnabled', title: 'Delete message', description: 'Only in channels you moderate.' },
  { key: 'timeoutEnabled', title: 'Timeout', description: 'Only in channels you moderate.' },
  { key: 'banEnabled', title: 'Ban', description: 'Only in channels you moderate.' },
]

export function ChatPage() {
  const { config, updateSettings } = usePeepochat()
  const { chat } = config

  return (
    <SettingsPage>
      <SettingsSection title="Feed" description="Message flow and limits for every channel.">
        <SettingsGroup>
          <SettingsSliderRow
            title="Max messages"
            description="Older messages are dropped once a channel holds this many."
            value={chat.maxLiveMessagesPerChannel}
            min={LIVE_MESSAGES_PER_CHANNEL_MIN}
            max={LIVE_MESSAGES_PER_CHANNEL_MAX}
            step={10}
            onChange={(maxLiveMessagesPerChannel) =>
              updateSettings('chat', { maxLiveMessagesPerChannel })
            }
          />
          <SettingsSwitchRow
            icon="clock"
            title="Show recent messages"
            description="Load messages sent before you joined the channel."
            value={chat.recentMessagesEnabled}
            onValueChange={(recentMessagesEnabled) =>
              updateSettings('chat', { recentMessagesEnabled })
            }
          />
          <SettingsSwitchRow
            icon="delete"
            title="Clear chat when instructed"
            description="Moderators are exempt from clear commands."
            value={chat.clearChatWhenInstructed}
            onValueChange={(clearChatWhenInstructed) =>
              updateSettings('chat', { clearChatWhenInstructed })
            }
          />
          <SettingsSwitchRow
            icon="ban"
            title="Hide blocked users"
            description="Hides messages from people you've blocked on Twitch, and stops them from pinging you."
            value={chat.hideBlockedUsers}
            onValueChange={(hideBlockedUsers) => updateSettings('chat', { hideBlockedUsers })}
          />
          <SettingsSwitchRow
            icon="pardon"
            title="Show suspicious activity"
            description="Show monitored or restricted messages in channels you moderate."
            value={chat.showSuspiciousActivity}
            onValueChange={(showSuspiciousActivity) =>
              updateSettings('chat', { showSuspiciousActivity })
            }
          />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Message content">
        <SettingsGroup>
          <SettingsSelectRow
            title="Deleted messages"
            value={chat.deletedMessagesBehavior}
            options={DELETED_OPTIONS}
            onChange={(deletedMessagesBehavior) =>
              updateSettings('chat', { deletedMessagesBehavior })
            }
          />
          <SettingsSelectRow
            title="GIF messages"
            description="How Tier 2 and Tier 3 subscriber GIFs appear."
            value={chat.gifMessageAppearance}
            options={GIF_OPTIONS}
            onChange={(gifMessageAppearance) => updateSettings('chat', { gifMessageAppearance })}
          />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Composer">
        <SettingsGroup>
          <SettingsSelectRow
            title="Chat modes button"
            value={chat.chatModesVisibility}
            options={CHAT_MODES_OPTIONS}
            onChange={(chatModesVisibility) => updateSettings('chat', { chatModesVisibility })}
          />
          <SettingsSwitchRow
            icon="emoji"
            title="Suggest emotes as you type"
            description="Type : before a word for the full list."
            value={chat.inlineEmoteSuggestions}
            onValueChange={(inlineEmoteSuggestions) =>
              updateSettings('chat', { inlineEmoteSuggestions })
            }
          />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection
        title="Gestures"
        description="Swiping right always opens the channel sidebar."
      >
        <SettingsGroup>
          <SettingsSelectRow
            title="Swipe left"
            value={chat.swipeLeftAction}
            options={SWIPE_LEFT_OPTIONS}
            onChange={(swipeLeftAction) => updateSettings('chat', { swipeLeftAction })}
          />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection
        title="Quick actions"
        description="Actions shown when you long-press a message."
      >
        <SettingsGroup>
          {QUICK_ACTIONS.map((action) => (
            <SettingsSwitchRow
              key={action.key}
              title={action.title}
              description={action.description}
              value={chat.messageQuickActions[action.key]}
              onValueChange={(enabled) =>
                updateSettings('chat', (current) => ({
                  messageQuickActions: { ...current.messageQuickActions, [action.key]: enabled },
                }))
              }
            />
          ))}
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  )
}
