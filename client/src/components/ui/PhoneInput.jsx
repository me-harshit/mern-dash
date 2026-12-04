import { useEffect, useRef } from 'react';
import intlTelInput from 'intl-tel-input';
import 'intl-tel-input/styles';

/**
 * International phone field with country flag + dial code — the legacy edit-profile page used the
 * intl-tel-input jQuery plugin; this wraps the current version of the same library.
 * value/onChange use the full international number (e.g. "+911234567890"), like legacy stored it.
 */
export default function PhoneInput({ id, value, onChange, invalid, initialCountry = 'in', className = '' }) {
  const inputRef = useRef(null);
  const itiRef = useRef(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const input = inputRef.current;
    const iti = intlTelInput(input, {
      initialCountry,
      separateDialCode: true,
      countrySearch: true,
      formatAsYouType: false,
      loadUtils: () => import('intl-tel-input/utils'),
    });
    itiRef.current = iti;
    if (value) iti.setNumber(value);

    const emit = () => {
      const typed = input.value.trim();
      onChangeRef.current?.(typed ? iti.getNumber() || `+${iti.getSelectedCountryData().dialCode}${typed}` : '');
    };
    input.addEventListener('input', emit);
    input.addEventListener('countrychange', emit);
    return () => {
      input.removeEventListener('input', emit);
      input.removeEventListener('countrychange', emit);
      iti.destroy();
      itiRef.current = null;
    };
    // initialise once; later value changes come from the user typing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`ui-phone ${className}`}>
      <input id={id} ref={inputRef} type="tel" className={`fs-12 form-control${invalid ? ' is-danger' : ''}`} />
    </div>
  );
}

