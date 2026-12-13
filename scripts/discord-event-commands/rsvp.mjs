export const rsvpCommand = {
  type: 1,
  name: 'rsvp',
  description: 'Privately RSVP to a Groupi event',
  options: [
    {
      type: 3,
      name: 'event',
      description: 'Choose one of your upcoming Groupi events',
      required: true,
      autocomplete: true,
    },
    {
      type: 3,
      name: 'answer',
      description: 'Your RSVP answer',
      required: true,
      choices: [
        { name: 'Yes', value: 'YES' },
        { name: 'Maybe', value: 'MAYBE' },
        { name: 'No', value: 'NO' },
      ],
    },
  ],
};
