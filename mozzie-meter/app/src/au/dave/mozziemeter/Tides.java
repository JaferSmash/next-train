package au.dave.mozziemeter;

import java.util.Calendar;
import java.util.TimeZone;

/** High tides of 2.4 m or more at Brisbane Bar. Brisbane City Council says tides over 2.4 m can hatch saltmarsh mosquitoes.
 *  From Maritime Safety Queensland's 2026 and 2027 tide tables. The list ends on 31 December 2027. */
class Tides {
    // Each run is its first day, then the highest tide on each following day, in centimetres
    private static final String T = "20261109:240,241;20261123:243,256,265,268,267,261,251;20261208:242,243,242,240;20261222:250,264,273,278,277,270,258,241;"
        + "20270106:240,243,244,244,243,241;20270120:252,267,277,281,278,269,253;20270205:241,244,246,245,241;20270218:252,265,272,273,266,254;"
        + "20270308:240;20270319:249,256,258,253,243;20270407:243,249,250;20270411:247,241;20270419:241,249,253,253,248,240;20270505:249,259,264,264;20270510:261,254,246;"
        + "20270519:253,254,252,248,241;20270602:245,258,268,273,275,271;20270609:263,252;20270616:245,249,249,248,245,241;"
        + "20270701:246,261,272,279,280,275;20270708:264,248;20270716:241,243,243,243,241;20270730:245,261,272,278,277,269,253;"
        + "20270828:243,258,266,268,262,249;20270926:240,249,251,247;20271002:241;20271029:244,248,248,244;"
        + "20271114:247,252,254,252,248,242;20271126:242,249,251,250,246,240;20271212:246,257,265,269,269,264,255,242;20271225:240,246,249,248,246,243";
    static final long[] time; static final double[] metres; static final long END;
    // Tidal mangrove and saltmarsh shore from Tweed Heads to Noosa, roughly
    private static final double[][] SHORE = {{-28.19, 153.52}, {-28.08, 153.44}, {-27.95, 153.40}, {-27.85, 153.36}, {-27.76, 153.34}, {-27.69, 153.31}, {-27.61, 153.30}, {-27.53, 153.27},
        {-27.46, 153.19}, {-27.41, 153.15}, {-27.36, 153.11}, {-27.31, 153.06}, {-27.27, 153.05}, {-27.19, 153.04}, {-27.15, 153.04}, {-27.10, 153.06}, {-27.03, 153.09}, {-26.97, 153.06},
        {-26.90, 153.07}, {-26.81, 153.11}, {-26.73, 153.11}, {-26.65, 153.07}, {-26.54, 153.07}, {-26.41, 153.05}, {-27.50, 153.42}, {-27.65, 153.42}, {-27.05, 153.15}};

    static long day(String yyyymmdd) { // 10 am in Queensland
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone("UTC")); c.clear();
        c.set(Integer.parseInt(yyyymmdd.substring(0, 4)), Integer.parseInt(yyyymmdd.substring(4, 6)) - 1, Integer.parseInt(yyyymmdd.substring(6, 8)));
        return c.getTimeInMillis();
    }
    static {
        java.util.ArrayList<long[]> l = new java.util.ArrayList<>();
        for (String run : T.split(";")) {
            long d = day(run.substring(0, 8));
            for (String cm : run.substring(9).split(",")) { l.add(new long[]{d, Long.parseLong(cm)}); d += 24 * Model.H; }
        }
        time = new long[l.size()]; metres = new double[l.size()];
        for (int i = 0; i < time.length; i++) { time[i] = l.get(i)[0]; metres[i] = l.get(i)[1] / 100.0; }
        END = day("20271231");
    }

    /** 1 within 5 km of that shore, fading to 0 at 20 km. The council says these mosquitoes fly at least 10 km. */
    static double near(double lat, double lon) {
        double km = 1e9;
        for (double[] p : SHORE) km = Math.min(km, Model.km(lat, lon, p[0], p[1]));
        return Math.max(0, Math.min(1, (20 - km) / 15));
    }
}
