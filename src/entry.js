const params = new URLSearchParams(location.search);

if (params.get('view') === '2d') {
  void import('./avatar-2d.js');
} else {
  // Default: WebGL 2.5D Live Character
  void import('./avatar-25d.js');
}
