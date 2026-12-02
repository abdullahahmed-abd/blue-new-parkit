import { Ob1, Ob2, Ob3, Ob4, Ob5, Ob6, Ob7, Ob8, Ob9, Welcome } from './firstrun';
import { CarType, LocationDenied, Permissions, SignIn } from './setup';
import { AddressSearch, Home, Offline, SavedPlaces, Searching, SpacesList, StreetUnknown } from './finding';
import { Armed, Freed, Notif, Nothing, NotThere, OnTheWay, ReportWhy, Taken } from './waiting';
import { Confirm, Given, LeavePrompt, LeaveUnknown, MarkParked, Parked, ReleasedScreen, Walk, YourCar } from './parking';
import { Profile, Settings } from './you';

/** The 40 screens of the flow board, by id. */
export const SCREEN_COMPONENTS = {
  welcome: Welcome,
  ob1: Ob1, ob2: Ob2, ob3: Ob3, ob4: Ob4, ob5: Ob5, ob6: Ob6, ob7: Ob7, ob8: Ob8, ob9: Ob9,
  signin: SignIn, cartype: CarType, perm: Permissions, locdenied: LocationDenied,
  home: Home, searching: Searching, list: SpacesList, unknown: StreetUnknown, search: AddressSearch, places: SavedPlaces, offline: Offline,
  nothing: Nothing, armed: Armed, notif: Notif, freed: Freed, ontheway: OnTheWay, notthere: NotThere, rwhy: ReportWhy, taken: Taken,
  markparked: MarkParked, parked: Parked, yourcar: YourCar, walk: Walk,
  leaveunknown: LeaveUnknown, leaveprompt: LeavePrompt, confirm: Confirm, released: ReleasedScreen, given: Given,
  profile: Profile, settings: Settings,
};
