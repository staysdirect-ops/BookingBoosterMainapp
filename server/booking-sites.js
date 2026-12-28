// The booking sites a host can keep in step with Bookingbooster, for the /booking-sites page and the home page.
// Two different lists, kept apart on purpose:
//   CALENDAR  sites that offer calendar links (iCal). Works today and is included in the plan. Booked dates only.
//             The same names as BB.ICAL_SITES in web/src/store-ext.js (test/booking-sites.test.js checks they match).
//   TWO_WAY   the booking sites Channex connects to (https://channex.io/integrations/). Coming soon: it needs Channex
//             to certify our connection and open the live account first, so nothing here may say it is available.
// Naming a site is not a claim that it partners with or endorses Bookingbooster. Hosts never see the Channex name
// (test/channex.test.js), so the page says "a channel manager".
'use strict';

// The big three are read by calendar link too, on top of the named sites in the app's catalogue.
const CALENDAR_MAIN = ['Airbnb', 'Booking.com', 'Vrbo'];
const CALENDAR = [
  ['UK and Ireland', ["Sawday's", 'Canopy & Stars', 'Pitchup', 'Hipcamp', 'Campanyon', 'Camplify', 'Campsites.co.uk', 'Coolstays', 'Glampsites', 'Quality Unearthed', 'Cottages.com', 'Hoseasons', 'The Travel Chapter', 'Hideaway Collection', 'Holiday Fox', 'Search and Stay', 'Reserve Apartments', 'Simply Owners', 'Lodge Lovers', 'Independent Cottages', 'Plum Guide', 'Holiday Lettings', 'Best of Wales', 'West Wales Holiday Cottages', 'Bookalighthouse.com', 'Eats & Retreats', 'Click Stay', 'The Rental Hive', 'Goboony']],
  ['Europe', ['Holidu', 'Ferienwohnungen.de', 'Casasrurales.net', 'Clubrural', 'Chambres-hotes.fr', 'Atraveo', 'e-domizil', 'FeWo-direkt', 'Abritel', 'Clévacances', 'Gîtes.com', 'Spain-Holiday.com', 'Bedandbreakfast.eu', 'Amivac', 'MagicStay', 'Adriago', 'Handiscover', 'Homelike', 'Wunderflats', 'Uniplaces']],
  ['Worldwide', ['Expedia', 'Stayz', 'Bookabach', 'Holiday Houses', 'Tripadvisor Rentals', 'Agoda Homes', 'Houfy', 'Misterb&b', 'Tripvillas', 'Glamping Hub', 'The Dyrt', 'Dubizzle Holiday Homes', 'Dtravel']],
  ['Your own calendars', ['Google Calendar', 'Outlook', 'Apple Calendar (iCloud)']],
  ['Booking systems and website plugins', ['Wix Hotels', 'MotoPress Hotel Booking', 'WP Booking System', 'HBook', 'WP Rentals', 'CozyStay', 'Anytime Booking', 'Bookster', 'Freetobook', 'Bedful', 'InnStyle', 'OwnerRez']],
];
const calendarCount = () => CALENDAR_MAIN.length + CALENDAR.reduce((n, [, a]) => n + a.length, 0);

// Every site on Channex's integrations page, A to Z.
const TWO_WAY = ['7beds', 'Agoda', 'Airbnb', 'Ascend Travel', 'Bed-and-Breakfast.it', 'Bookd', 'Bookeasy', 'Booking.com', 'Check24', 'Crewdogs', 'Ctoutvert / Secureholiday',
  'Despegar', 'Didatravel', 'eDreams', 'Emerging Travel Group', 'Expedia', 'feratel', 'Getaroom', 'Glamping Hub', 'Google Hotels & Vacation Rentals', 'HeyTrip', 'Hipcamp', 'Hookusbookus',
  'Hopper', 'Hopper Homes', 'Hostelhop', 'Hostelworld', 'Hotel Tonight', 'Hotel Trader', 'Hotelbeds', 'Hotelnetwork', 'HotelREZ', 'HotelSpecials', 'Hotely.cz', 'Hoterip', 'HRS', 'HRS Australia',
  'Hyperguest', 'Inntopia', 'Kizan Tourism', 'KliknBook', 'Klook', 'LocalOTA', 'MakeMyTrip', 'MG Bedbank', 'Ministry of Villas', 'Mitchell Corp', 'Moverii', 'Mr & Mrs Smith', 'Noclegi.pl',
  'Nocowanie.pl', 'Nuitee', 'OpenGDS.com', 'OutReserve', 'Pitchup', 'PriceTravel', 'Ratedock', 'Reconline', 'Resonline', 'RevNGo.com', 'Roibos', 'Roombeast', 'Spot2nite', 'Szallas',
  'Tablet Michelin', 'TBO Holidays', 'Tiket', 'TravelgateX', 'Travelminit', 'Traveloka', 'Travia', 'Trip Affiliates', 'Trip.com', 'VacanceSelect', 'Vrbo', 'Waverick', 'WebBeds', 'Wink',
  'World2Meet (W2M)', 'Yatra'];
// The ones that matter most to UK holiday let hosts, grouped. Every name here is also in TWO_WAY.
const TWO_WAY_PICKS = [
  ['The main booking sites', ['Airbnb', 'Booking.com', 'Vrbo', 'Expedia', 'Google Hotels & Vacation Rentals']],
  ['Glamping, camping and rural stays', ['Hipcamp', 'Pitchup', 'Glamping Hub']],
  ['More holiday home guests', ['Hopper Homes']],
  ['Guests from overseas', ['Agoda', 'Trip.com', 'Check24', 'HotelSpecials']],
  ['Boutique and luxury', ['Mr & Mrs Smith', 'Tablet Michelin']],
  ['Rooms and hostels', ['Hostelworld', 'Hotel Tonight']],
];
// What we would switch on first, in order.
const LAUNCH_FIRST = ['Airbnb', 'Booking.com', 'Vrbo'];
const LAUNCH_NEXT = ['Expedia', 'Google Hotels & Vacation Rentals', 'Hipcamp'];

module.exports = { CALENDAR_MAIN, CALENDAR, calendarCount, TWO_WAY, TWO_WAY_PICKS, LAUNCH_FIRST, LAUNCH_NEXT };
