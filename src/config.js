// The showcase's settings. `name` names the multiplayer rooms, so two games that
// share a name put their players in the same room.
export const GAME = {
  name: 'nexus-stack-showcase', // letters, digits, "-" and "_"
  title: 'Nexus Stack Showcase',
  repo: 'github.com/switch-900/nexus-stack', // where the stack this is built with lives: shown on the page and in the menu
  bitmap: 840000, // the district shown when the page has no ?bitmap=
  music: '3eb5b8f249759c7a3fa6683a7f51d288af0aeffa847904a18c0fb382ca46c1b2i0', // the inscription played as music; ?music=<id> plays another
  avatars: 8, // autonomous avatars when the page has no ?avatars=
  items: 'auto', // how many parcels have their item loaded: a number, 'all', or 'auto' for as many as draw smoothly; ?assets=
  speed: 40, // how fast you walk, in metres a second; ?speed=
  parcelMetres: 100, // the side of a 1x1 parcel; a 3x3 parcel is 300 m across
}
