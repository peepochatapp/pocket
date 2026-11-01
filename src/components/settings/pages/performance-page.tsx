import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
  SettingsSwitchRow,
} from '@/components/settings/settings-primitives'

// Placeholder copy until the mobile optimizations (low-end devices,
// background behavior) are designed. Nothing here is saved.
const SECTIONS = [
  {
    title: 'Lorem ipsum',
    description: 'Dolor sit amet, consectetur adipiscing elit.',
    rows: [
      { title: 'Lorem ipsum dolor', description: 'Sed do eiusmod tempor incididunt ut labore et dolore.' },
      { title: 'Consectetur adipiscing', description: 'Ut enim ad minim veniam, quis nostrud exercitation.' },
    ],
  },
  {
    title: 'Dolor sit amet',
    description: 'Duis aute irure dolor in reprehenderit in voluptate.',
    rows: [
      { title: 'Excepteur sint occaecat', description: 'Cupidatat non proident, sunt in culpa qui officia.' },
      { title: 'Velit esse cillum', description: 'Fugiat nulla pariatur, ullamco laboris nisi ut aliquip.' },
    ],
  },
]

export function PerformancePage() {
  return (
    <SettingsPage>
      {SECTIONS.map((section) => (
        <SettingsSection key={section.title} title={section.title} description={section.description} soon>
          <SettingsGroup>
            {section.rows.map((row) => (
              <SettingsSwitchRow
                key={row.title}
                title={row.title}
                description={row.description}
                value={false}
                onValueChange={() => {}}
                disabled
              />
            ))}
          </SettingsGroup>
        </SettingsSection>
      ))}
    </SettingsPage>
  )
}
