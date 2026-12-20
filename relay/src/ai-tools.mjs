/* The tools TurkMaps AI may ask the app to run: the app's own transport tools (transit_data/src/19-assistant.js, AI_TOOLS),
   in Workers AI's function format. Generated from the app; transit_data/test/ai-relay.test.cjs fails if the two drift apart.
   They are fixed here, not sent by the phone, so the relay cannot be used to run anything else. */
export const AI_TOOL_SCHEMAS = Object.freeze([
 {
  "type": "function",
  "function": {
   "name": "search_place",
   "description": "Resolve a place, landmark, street or district in this city to coordinates. Use this before tools that need a location.",
   "parameters": {
    "type": "object",
    "properties": {
     "query": {
      "type": "string"
     }
    },
    "required": [
     "query"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "find_nearby",
   "description": "Real places of a category near a location, nearest first. category must be one of: food, cafe, hospital, pharmacy, atm, bank, market, hotel, toilets, police, fuel, museum, park, worship, bar.",
   "parameters": {
    "type": "object",
    "properties": {
     "category": {
      "type": "string"
     },
     "place": {
      "type": "string",
      "description": "omit to use the map centre or the user location"
     }
    },
    "required": [
     "category"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "nearest_stops",
   "description": "Nearest transit stops to a place, with the lines serving each and the walk in minutes.",
   "parameters": {
    "type": "object",
    "properties": {
     "place": {
      "type": "string"
     }
    },
    "required": [
     "place"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "plan_route",
   "description": "Plan a journey between two places and draw it on the map. Returns clock times, travel and waiting minutes, transfers, and PER LEG: where each departure time came from (a published timetable, an operator frequency, or an assumption), whether the change onto it is comfortable or tight, and how many minutes there are to spare. Use depart_at or arrive_by for a specific time; omit both for now.",
   "parameters": {
    "type": "object",
    "properties": {
     "from": {
      "type": "string"
     },
     "to": {
      "type": "string"
     },
     "depart_at": {
      "type": "string",
      "description": "HH:MM, 24-hour, in this city's local time"
     },
     "arrive_by": {
      "type": "string",
      "description": "HH:MM, 24-hour — the journey is planned backwards from it"
     }
    },
    "required": [
     "from",
     "to"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "next_departures",
   "description": "When the next vehicle on a line leaves, and how well that is known. Where the operator publishes a timetable for that stop this gives the actual clock times; otherwise it gives the expected wait for the line's published frequency and says so. Also reports a line that is shut or has finished for the day.",
   "parameters": {
    "type": "object",
    "properties": {
     "line": {
      "type": "string"
     },
     "place": {
      "type": "string",
      "description": "the station or stop; omit for the line in general"
     }
    },
    "required": [
     "line"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "check_transfer",
   "description": "Whether a change between two lines at a station actually works: the measured walk, the interchange buffer, when you can be on the platform, the next departure, and the minutes to spare. Verdicts are safe, ok, tight, risky, infeasible — or 'frequency' when the onward line publishes no timetable, in which case there is no specific departure to catch or miss.",
   "parameters": {
    "type": "object",
    "properties": {
     "from_line": {
      "type": "string"
     },
     "to_line": {
      "type": "string"
     },
     "station": {
      "type": "string"
     },
     "arriving_at": {
      "type": "string",
      "description": "HH:MM; omit for now"
     }
    },
    "required": [
     "from_line",
     "to_line",
     "station"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "what_if_later",
   "description": "Re-time the journey already planned, leaving a given number of minutes later or earlier (use a negative number for earlier). Returns the new departure and arrival and how much later you would actually arrive — which is often not the same as the delay, because the waits fall differently.",
   "parameters": {
    "type": "object",
    "properties": {
     "minutes_later": {
      "type": "number"
     }
    },
    "required": [
     "minutes_later"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "bus_routes_at",
   "description": "Bus routes serving a stop.",
   "parameters": {
    "type": "object",
    "properties": {
     "place": {
      "type": "string"
     }
    },
    "required": [
     "place"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "fare_info",
   "description": "Current published fares for this city.",
   "parameters": {
    "type": "object",
    "properties": {}
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "line_info",
   "description": "Everything known about one line by its ref (M2, T1, Marmaray, 500T, …): route, number of stations, operating hours, frequency, whether it is running right now, any service alert, and for buses the EXACT first and last departure today with the interval. Use this for questions like \"when is the last ride today\".",
   "parameters": {
    "type": "object",
    "properties": {
     "ref": {
      "type": "string"
     }
    },
    "required": [
     "ref"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "list_lines",
   "description": "Every line in this city with its ref, mode and end points. Use it to find a line when the user describes it instead of naming it, or to answer \"which lines are there\".",
   "parameters": {
    "type": "object",
    "properties": {
     "mode": {
      "type": "string",
      "description": "optional filter: metro, tram, ferry, funicular, cable, marmaray, suburban, metrobus, bus"
     }
    }
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "station_info",
   "description": "A station: which lines serve it, whether it is an interchange, step-free access, lifts and escalators where known.",
   "parameters": {
    "type": "object",
    "properties": {
     "name": {
      "type": "string"
     }
    },
    "required": [
     "name"
    ]
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "service_alerts",
   "description": "Current service disruptions, closures and suspensions for this city.",
   "parameters": {
    "type": "object",
    "properties": {}
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "city_info",
   "description": "Which city is loaded, what modes it has, how big the network is, and the CURRENT local date and time in that city. Call this whenever the question involves today, now, or the time.",
   "parameters": {
    "type": "object",
    "properties": {}
   }
  }
 },
 {
  "type": "function",
  "function": {
   "name": "transit_facts",
   "description": "Official facts about the transport system itself, each with its source: a line's length, stations, trains, opening dates and history, daily riders, end-to-end time, operating hours and interchanges; the province's totals such as km of rail; lines being built with their contract values. Also what TurkMaps' own map shows, labelled as such.",
   "parameters": {
    "type": "object",
    "properties": {
     "subject": {
      "type": "string",
      "description": "a line ref (M2, Marmaray, T1), 'network' for the province's totals, or 'projects' for lines being built"
     }
    },
    "required": [
     "subject"
    ]
   }
  }
 }
]);
