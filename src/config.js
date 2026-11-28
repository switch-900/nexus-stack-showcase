// The showcase's settings. `name` names the multiplayer rooms, so two games that
// share a name put their players in the same room.
export const GAME = {
  name: 'nexus-stack-showcase', // letters, digits, "-" and "_"
  title: 'Nexus Stack Showcase',
  bitmap: 840000, // the district shown when the page has no ?bitmap=
  avatars: 8, // autonomous avatars when the page has no ?avatars=
  models: 24, // BRC-420 3D models stood on parcels when the page has no ?assets=
  parcelMetres: 100, // the side of a 1x1 parcel; a 3x3 parcel is 300 m across
}
