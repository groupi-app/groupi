'use client';

import useOnclickOutside from 'react-cool-onclickoutside';
import type { Doc } from '@/convex/_generated/dataModel';
import usePlacesAutocomplete from 'use-places-autocomplete';
import { useLoadScript } from '@react-google-maps/api';
import { env } from '@/env.mjs';
import { useEffect, type ComponentProps } from 'react';

const libraries: ('places' | 'drawing' | 'geometry' | 'visualization')[] = [
  'places',
];

interface LocationInputProps
  extends Pick<
    ComponentProps<'input'>,
    | 'value'
    | 'name'
    | 'onBlur'
    | 'id'
    | 'ref'
    | 'aria-describedby'
    | 'aria-invalid'
    | 'maxLength'
  > {
  dataTest: string;
  onLocationChange: (
    label: string,
    place?: Doc<'events'>['locationPlace']
  ) => void;
}

export function LocationInput({
  dataTest,
  onLocationChange,
  value,
  ...inputProps
}: LocationInputProps) {
  const { isLoaded } = useLoadScript({
    googleMapsApiKey: env.NEXT_PUBLIC_GOOGLE_API_KEY || '',
    libraries,
  });
  const {
    init,
    suggestions: { status, data },
    setValue,
    clearSuggestions,
  } = usePlacesAutocomplete({
    initOnMount: false,
    debounce: 300,
  });

  useEffect(() => {
    if (isLoaded) init();
  }, [init, isLoaded]);

  const handleSelect = (address: string, placeId: string) => {
    onLocationChange(address, { placeId });
    setValue(address, false);
    clearSuggestions();
  };

  const ref = useOnclickOutside(() => {
    clearSuggestions();
  });

  const hasSuggestions = status === 'OK' && data.length > 0;

  return (
    <div ref={ref} className='relative'>
      <input
        {...inputProps}
        data-test={dataTest}
        className='flex h-10 w-full rounded-input border border-input bg-background px-4 py-2 text-base text-foreground ring-offset-background transition-all duration-fast placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50'
        placeholder="123 Main St... or 'My house'"
        value={value ?? ''}
        onChange={e => {
          onLocationChange(e.target.value);
          setValue(e.target.value);
        }}
        autoComplete='off'
      />

      {hasSuggestions && (
        <ul className='absolute z-popover mt-1 w-full overflow-hidden rounded-dropdown border bg-popover p-1 shadow-floating'>
          <li className='px-2 py-1.5 text-xs font-medium text-muted-foreground'>
            Suggestions
          </li>
          {data.map(({ place_id, description }) => (
            <li key={place_id}>
              <button
                type='button'
                className='w-full cursor-pointer rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent'
                onMouseDown={e => e.preventDefault()}
                onClick={() => handleSelect(description, place_id)}
              >
                {description}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
