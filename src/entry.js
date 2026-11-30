const params = new URLSearchParams(location.search);
const viewParam = params.get('view');
const isDevReview = import.meta.env.DEV && (params.has('review') || params.has('sprite'));

if (viewParam === '3d' || isDevReview) {
  void import('./main.js');
} else if (viewParam === '2d') {
  void import('./avatar-2d.js');
} else {
  // Default: WebGL 2.5D Live Semi-Realistic Portrait
  void import('./avatar-25d.js');
}
