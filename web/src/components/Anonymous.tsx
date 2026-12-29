import { Icon } from './Icon';

/** Where a donor's name would be: nobody can read who gave, the organizer included. */
export function Anonymous() {
  return (
    <span className="anon">
      <Icon name="eyeOff" size={15} />
      Anonymous
    </span>
  );
}
