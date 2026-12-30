// An email to the person who runs the app, with the details that help to find a fault.
// It holds no trips or account details, and nothing is sent until the writer presses send.
export function problemEmail(address, {release, collected, tab, online, waiting, device}, now) {
  const body = ['What went wrong?', '', '', 'What were you doing just before?', '', '', 'A screenshot helps, if you have one.', '', '--- App details ---',
    `Time: ${now.toISOString()}`, `Tab: ${tab}`, `Signal: ${online ? 'yes' : 'no'}`, `Trips waiting to sync: ${waiting}`, `Readings collected: ${collected || 'none'}`, `App version: ${release || 'unknown'}`, `Device: ${device}`].join('\r\n');
  return `mailto:${encodeURIComponent(address).replace('%40', '@')}?subject=${encodeURIComponent('Chalkstream Watch problem')}&body=${encodeURIComponent(body)}`;
}
