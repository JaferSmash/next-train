// Lookouts from Noosa to Angourie, north to south. Positions are good to about 500 m; the Map button searches by name.
// zone: Bureau coastal waters district. w: which weather point below to use.
// near: how close whales tend to pass, 1 = headland sticking out into their path, 0.9 = most, 0.8 = coast set back from it. A judgement, not a measurement.
(function (G) {
  const Q = 'QLD_MW012', M = 'QLD_MW014', N = 'NSW_MW008';
  G.POINTS = [[-26.40, 153.20], [-26.75, 153.25], [-27.03, 153.52], [-27.42, 153.60], [-28.12, 153.55], [-28.34, 153.65], [-28.64, 153.70], [-28.84, 153.67], [-29.12, 153.51], [-29.43, 153.43]];
  G.SITES = [
    ['hells', 'Hells Gates', 'Noosa National Park', -26.380, 153.120, Q, 0, .9, 'A walk along the coastal track. Dolphin Point, on the same track, is closer to the car park.'],
    ['perry', 'Point Perry', 'Coolum', -26.535, 153.096, Q, 0, .8, 'Roadside lookout. Point Arkwright, just south, is another good one.'],
    ['alex', 'Alexandra Headland', 'Mooloolaba', -26.672, 153.106, Q, 1, .8, 'Grassy bluff beside the road, easy with kids.'],
    ['cart', 'Point Cartwright', 'Buddina', -26.680, 153.138, Q, 1, .9, 'High headland by the lighthouse, with a wide view north and east.'],
    ['moffat', 'Moffat Headland', 'Caloundra', -26.791, 153.143, Q, 1, .8, 'Cliff-top park above Moffat Beach.'],
    ['moreton', 'Cape Moreton', 'Moreton Island', -27.032, 153.466, Q, 2, 1, 'Lighthouse walk. You need a ferry and a four-wheel drive.', 1],
    ['point', 'Point Lookout', 'North Stradbroke Island', -27.434, 153.545, M, 3, 1, 'The North Gorge walk. Researchers count whales from this headland. You need the ferry.', 1],
    ['burleigh', 'Burleigh Headland', 'Gold Coast', -28.096, 153.458, M, 4, .8, 'Tumgun Lookout, a short walk up from the beach.'],
    ['danger', 'Point Danger', 'Coolangatta', -28.165, 153.551, M, 4, .9, 'Lookout by the lighthouse on the state border.'],
    ['fingal', 'Fingal Head', 'Tweed', -28.200, 153.571, N, 4, .9, 'Short walk to the lighthouse headland.'],
    ['cabarita', 'Norries Headland', 'Cabarita Beach', -28.330, 153.579, N, 5, .9, 'Headland boardwalk beside Cabarita Beach.'],
    ['hastings', 'Hastings Point', 'Tweed Coast', -28.363, 153.580, N, 5, .9, 'Low headland. Bring a chair.'],
    ['byron', 'Cape Byron', 'Byron Bay', -28.639, 153.636, N, 6, 1, 'The most easterly point of the mainland, by the lighthouse. Most whales pass within 10 km.'],
    ['lennox', 'Pat Morton Lookout', 'Lennox Head', -28.805, 153.603, N, 7, .9, 'On top of Lennox Point, beside the car park.'],
    ['ballina', 'Ballina Head', 'Ballina', -28.867, 153.592, N, 7, .8, 'Lookout by the lighthouse on the north side of the river.'],
    ['evans', 'Razorback Lookout', 'Evans Head', -29.115, 153.439, N, 8, .9, 'About 45 m up, with free fixed binoculars and level paths.'],
    ['iluka', 'Iluka Bluff', 'Iluka', -29.397, 153.372, N, 9, .8, 'Short walk to a national park lookout.'],
    ['yamba', 'Pilot Hill', 'Yamba', -29.432, 153.364, N, 9, .8, 'Grassy hill by the lighthouse, above Main Beach.'],
    ['angourie', 'Dirrangan Lookout', 'Angourie', -29.479, 153.366, N, 9, .9, 'On the Angourie walking track, just south of Yamba.'],
  ].map(a => ({ id: a[0], name: a[1], area: a[2], lat: a[3], lon: a[4], zone: a[5], w: a[6], near: a[7], note: a[8], ferry: !!a[9], nsw: a[5] === N }));
  G.ZONES = { QLD_MW012: 'IDQ11290', QLD_MW014: 'IDQ11290', NSW_MW008: 'IDN11001' };
})(typeof window !== 'undefined' ? window : module.exports);
