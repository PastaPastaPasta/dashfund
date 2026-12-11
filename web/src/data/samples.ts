// Sample fundraisers: what the site shows without a network, and what the test network is seeded with.
// The people and organisations in them are invented.
export interface Sample {
  slug: string;
  title: string;
  kind: 'project' | 'cause';
  category: string;
  location: string | null;
  goal: number;
  summary: string;
  link: string | null;
  story: string;
  spending: [string, number][];
  /** Amount in DASH, message, hours ago. */
  donations: [number, string | null, number][];
  address: string;
  viewingKey: string;
}

export const SAMPLES: Sample[] = [
  {
    "slug": "market",
    "title": "A Dash point of sale for market vendors in Accra",
    "kind": "project",
    "category": "open-source",
    "location": "Accra, Ghana",
    "goal": 120,
    "summary": "A free, offline-friendly checkout app so stallholders can take Dash without a card terminal.",
    "link": "https://example.org/market-pos",
    "story": "Most stallholders at Makola Market take cash and mobile money. Card terminals cost a month of income, and their fees eat the margin on a bag of tomatoes.\n\nWe are three developers and one very patient vendor. Over the last year we built a small checkout app that runs on a secondhand Android phone: type the price, show a code, the customer pays in Dash. It keeps working when the network drops and settles when it comes back.\n\nTwelve stalls have used the test version since August. This fundraiser pays for the work that turns a prototype into something a vendor can install alone: a Twi and Ga translation, receipt printing over Bluetooth, and a month of on-site support while the first hundred stalls set up.\n\nEverything we write is open source, and we will publish a short report with what worked and what did not.",
    "spending": [
      [
        "Translation into Twi and Ga",
        18
      ],
      [
        "Bluetooth receipt printing",
        34
      ],
      [
        "On-site setup for 100 stalls",
        46
      ],
      [
        "Phones for vendors without one",
        22
      ]
    ],
    "donations": [
      [
        5,
        "For the tomato stalls",
        2
      ],
      [
        1.5,
        "Great idea",
        9
      ],
      [
        12,
        null,
        26
      ],
      [
        0.5,
        "Makola forever",
        40
      ],
      [
        3,
        "Ship the Twi version first!",
        70
      ],
      [
        20,
        null,
        120
      ],
      [
        0.25,
        null,
        190
      ]
    ],
    "address": "tdash1zzutgzpgyatzyf0whmp70tc9p5nxsq762hh6wljwanqa3kenhn0kkkm2q39t4jkcjq7dxxqe4u7vt",
    "viewingKey": "61aba3bf41d2e3083a5a08184b3490d30e6ccc0a43b8c3b2b6e65e86816c4472c61b61796548373982383658fc0114156b1372a25ba4cd9744d586697c10e423"
  },
  {
    "slug": "docs",
    "title": "Spanish translation of the Dash Platform docs",
    "kind": "project",
    "category": "education",
    "location": null,
    "goal": 40,
    "summary": "Every tutorial, reference page and code comment, translated and reviewed by native speakers.",
    "link": "https://example.org/docs-es",
    "story": "About a fifth of the people who ask for help building on Dash Platform ask in Spanish. The documentation they are sent to is in English.\n\nWe are a group of five translators and two developers from Colombia, Mexico and Spain. We have already translated the getting-started guide as a trial, and it has been read more than the original on some days.\n\nThe goal covers the remaining 140 pages, a technical review of every code sample, and a glossary so that the same term is always translated the same way. Translators are paid per reviewed page.\n\nWhen it is done, the translation lives in the public docs repository, where anyone can correct it.",
    "spending": [
      [
        "Translation, 140 pages",
        24
      ],
      [
        "Technical review of code samples",
        10
      ],
      [
        "Glossary and style guide",
        6
      ]
    ],
    "donations": [
      [
        2,
        "Gracias por esto",
        5
      ],
      [
        0.8,
        null,
        30
      ],
      [
        4,
        "Por fin en español",
        52
      ],
      [
        1,
        null,
        100
      ]
    ],
    "address": "tdash1zzv73qjmwxv9v84vyv8932kw5kz898m92c7ugwusen00me60lyyd0h5zu29yqzl0n3c322qzzqjy5",
    "viewingKey": "23b1675906e1d5470d562107ea025abfc3ffe7c6179e48422a15f461c6805e96ded86b831e44486ca51c2f150c8bc78d31cdf4bcbafd5e150c64f4b45a5a5013"
  },
  {
    "slug": "servers",
    "title": "Public test nodes for Dash developers, for one year",
    "kind": "project",
    "category": "infrastructure",
    "location": "Frankfurt and Singapore",
    "goal": 85,
    "summary": "Six always-on nodes anyone can point a test app at, with a status page and no sign-up.",
    "link": null,
    "story": "Every developer who starts on Dash Platform hits the same wall on day one: you need a node to talk to, and running one takes an afternoon you wanted to spend on your app.\n\nWe run six test nodes today, paid out of pocket. They serve about forty thousand requests a day from people we have never met, which is exactly the point.\n\nThis fundraiser keeps them online for a year and adds two things people keep asking for: a second region so that Asia is not 300 ms away, and a public status page so that nobody has to wonder whether it is their code or our node.\n\nCosts are hosting and nothing else. The bills will be posted each quarter.",
    "spending": [
      [
        "Hosting, six nodes, twelve months",
        58
      ],
      [
        "Second region",
        21
      ],
      [
        "Status page and monitoring",
        6
      ]
    ],
    "donations": [
      [
        10,
        "Thanks for the uptime",
        14
      ],
      [
        2.5,
        null,
        33
      ],
      [
        1,
        "Saved my hackathon",
        61
      ],
      [
        15,
        null,
        170
      ],
      [
        0.7,
        null,
        200
      ],
      [
        3,
        "Singapore please",
        260
      ]
    ],
    "address": "tdash1zpl0dy0sjlm8qjltqmdm5dv4u95wrewwslts0c9paupjl92q0slvec030gmdmqdm5dxhyqq04jjcm",
    "viewingKey": "44a1e5e75d8bceffeb0ced89f4c4056f55cb866b48c80682fe5cf6dc46aca6ef0991709c1c0afd49779b0cea6b2f3b2f94a98cb28ad6837018a95d7c6a335a01"
  },
  {
    "slug": "meetup",
    "title": "Six Dash evenings in Medellín",
    "kind": "project",
    "category": "events",
    "location": "Medellín, Colombia",
    "goal": 30,
    "summary": "A monthly meetup with a talk, a hands-on table and food, free to attend.",
    "link": null,
    "story": "We held our first meetup in a borrowed classroom in March. Nineteen people came, four of them paid for coffee in Dash for the first time, and one of them now works on a wallet.\n\nWe want to do it properly for six months: a room with a projector, a short talk, and a table where anyone can sit down with a laptop and get their first app running with help.\n\nThe goal covers the room, food, and travel for two speakers from outside the city. Organizers are volunteers.\n\nEvery evening is recorded and posted.",
    "spending": [
      [
        "Room and projector, six evenings",
        12
      ],
      [
        "Food and coffee",
        9
      ],
      [
        "Speaker travel",
        9
      ]
    ],
    "donations": [
      [
        1,
        "Nos vemos allí",
        3
      ],
      [
        0.5,
        null,
        20
      ],
      [
        2,
        "Parce, buenísimo",
        44
      ]
    ],
    "address": "tdash1zzwfdhmdesqwvl3ukmhed7zrpns6pg7qeyynnw4cghxdt6ea3ht72zjryj9y80jyugf7lxq28fmgs",
    "viewingKey": "4a2acf199ac6364ea362fb569810a9dcd528654e933e1ddd02559a9a9691c3e325090d24b5bd982f6a31a4d41aa6689ef8fd33e9e1ffd66b4e36c67ca8ee911d"
  },
  {
    "slug": "code",
    "title": "An independent security review of an open-source wallet library",
    "kind": "project",
    "category": "open-source",
    "location": null,
    "goal": 150,
    "summary": "Four weeks of review by an outside firm, with the full report published.",
    "link": "https://example.org/wallet-review",
    "story": "Our key-handling library is used by three wallets and a growing number of apps. It has good tests and has never been reviewed by anyone who did not write it.\n\nWe have a quote from an independent firm for a four-week review covering key derivation, signing and storage. The scope and the quote are public.\n\nDonations pay the firm directly at the end of the review. If we raise less than the goal, the scope shrinks to key derivation and signing first.\n\nThe report will be published in full, including anything embarrassing.",
    "spending": [
      [
        "Review, four weeks",
        135
      ],
      [
        "Fixes and retest",
        15
      ]
    ],
    "donations": [
      [
        25,
        null,
        8
      ],
      [
        5,
        "Audits are the unglamorous part. Thank you.",
        21
      ],
      [
        2,
        null,
        50
      ],
      [
        40,
        "From a wallet that depends on this",
        90
      ],
      [
        1,
        null,
        140
      ]
    ],
    "address": "tdash1zrplwu69kt0wz09e6um2hqhjaw03fhael7k86v9csp55undagm84ny8d02vssy3t964lsds20mww0",
    "viewingKey": "b8c24b8184fa0d86205d90f6b33a2a330b6a6b878bc51a73089e316420f21769a6f0baa7974857158c22b0af89e8cba70df7b094f9e657e3c7e8b90a991c9508"
  },
  {
    "slug": "library",
    "title": "Rebuild the flooded reading room in Barangay Lahug",
    "kind": "cause",
    "category": "emergency",
    "location": "Cebu, Philippines",
    "goal": 60,
    "summary": "The October flood took 2,300 books and every shelf. The children still come after school.",
    "link": null,
    "story": "Our reading room is one rented ground floor with a blue door. For nine years, forty to sixty children have come after school to read and do homework where there is light and quiet.\n\nOn the night of the flood the water reached the second shelf in twenty minutes. We saved the encyclopedias because they were on top. Everything else, 2,300 books, the shelves and both computers, was lost.\n\nThe children still come. They sit on the floor with the books neighbours have brought.\n\nWe are raising enough to replace the shelves with steel ones raised off the floor, buy books in Cebuano, Filipino and English, and replace one computer. Two carpenters from the barangay have offered their work for free.",
    "spending": [
      [
        "Steel shelving, raised",
        14
      ],
      [
        "Books, about 1,500",
        31
      ],
      [
        "One computer",
        9
      ],
      [
        "Repainting and repairs",
        6
      ]
    ],
    "donations": [
      [
        3,
        "From one library kid to another",
        1
      ],
      [
        0.5,
        null,
        6
      ],
      [
        8,
        null,
        18
      ],
      [
        1,
        "Stay dry",
        29
      ],
      [
        2,
        "For the blue door",
        47
      ],
      [
        0.2,
        null,
        80
      ],
      [
        5,
        "Books in Cebuano first",
        110
      ],
      [
        1.2,
        null,
        150
      ]
    ],
    "address": "tdash1zrr52j2shqj57sz5caw87w2r0rll6ux3wdjf9uezds9qdw52m5uql5yx27l6eqvezutpj8q03hvw5",
    "viewingKey": "6528ce40f0177d7a842cf530f8a8cc9ec15e02864499d9530fac5dabee6331687883c008288819dfd2078f45a3d2e259311c5c6d5779dff896017ec88b86a838"
  },
  {
    "slug": "dog",
    "title": "Surgery and recovery for Luna, a rescued dog",
    "kind": "cause",
    "category": "animals",
    "location": "Porto, Portugal",
    "goal": 12,
    "summary": "Luna was hit by a car in November. She needs a second operation on her hip to walk again.",
    "link": null,
    "story": "Luna was found by the road outside Porto with a broken hip. A shelter volunteer took her in, and the first operation went well.\n\nThe vet says she needs a second one to set the joint, then eight weeks of rest and physiotherapy. Without it she will not walk on that leg.\n\nThe shelter has paid for everything so far and has no more to give. The estimate from the clinic is below, line by line.\n\nLuna is three, gentle, and has a family waiting to adopt her once she can climb their stairs.",
    "spending": [
      [
        "Second operation",
        7
      ],
      [
        "Physiotherapy, eight weeks",
        3.5
      ],
      [
        "Medication and check-ups",
        1.5
      ]
    ],
    "donations": [
      [
        0.3,
        "Run again soon, Luna",
        4
      ],
      [
        1,
        null,
        12
      ],
      [
        0.1,
        null,
        25
      ],
      [
        2,
        "Boa sorte",
        38
      ],
      [
        0.5,
        "For the stairs",
        60
      ]
    ],
    "address": "tdash1zplamkm9juamcypzqqu0z2fap0nyxpefff280vaq83crvsc9mtp6ja9tjxsmz90eqj3spygv2xf4m",
    "viewingKey": "240aceeb6d01d7316de911e9965ac8ccca62cc3214bcda2c5da070c3fe5a0cafa1efd4c30b33c3f045224ebdd6a01b011d20c94dc3593f7c12b626d895096c1b"
  },
  {
    "slug": "solar",
    "title": "Solar power for a village clinic's vaccine fridge",
    "kind": "cause",
    "category": "medical",
    "location": "Kasungu District, Malawi",
    "goal": 45,
    "summary": "When the grid fails, the fridge warms up and a month of vaccines is thrown away.",
    "link": null,
    "story": "The clinic at Chulu serves about nine thousand people. It has one vaccine fridge and a grid connection that fails most weeks, sometimes for two days.\n\nWhen the fridge warms past eight degrees, the nurse has to discard what is inside. Last rainy season that happened four times.\n\nA solar array with a battery sized for the fridge and three lights costs less than the vaccines lost in a year. A local installer has quoted the work and will train two clinic staff to maintain it.\n\nWe will post the temperature log from the fridge every month for the first year.",
    "spending": [
      [
        "Panels and battery",
        29
      ],
      [
        "Installation and wiring",
        9
      ],
      [
        "Training and spare parts",
        4
      ],
      [
        "Temperature logger",
        3
      ]
    ],
    "donations": [
      [
        6,
        null,
        7
      ],
      [
        1,
        "Keep them cold",
        16
      ],
      [
        10,
        "From a nurse",
        35
      ],
      [
        0.4,
        null,
        58
      ],
      [
        2.5,
        null,
        99
      ]
    ],
    "address": "tdash1zzjvazrqvd88fht8ye6dkm2c5ltf79hqdz63h00f55y3xv2z8cxhyfalpx8fnywy9vw0w8gzgknnp",
    "viewingKey": "1e99301b4502e4c0b5ee7a138ba736a59bb522980878347e920b0fc522f7f1c50d34b9fa38918fd54c02308e8d6b9da16da85a22151737625dd74b6c964e8711"
  },
  {
    "slug": "students",
    "title": "Coding scholarships for ten students in Nairobi",
    "kind": "cause",
    "category": "education",
    "location": "Nairobi, Kenya",
    "goal": 55,
    "summary": "A six-month evening course, a laptop on loan and a bus pass for ten students who could not pay.",
    "link": null,
    "story": "Our evening school teaches programming to about sixty students a year. Most pay a little. Every term, a dozen who pass the entrance test cannot pay anything, and we turn most of them away.\n\nThis fundraiser is for ten of them. It covers six months of tuition, a refurbished laptop on loan, and a bus pass, which matters more than it sounds: the most common reason a student drops out is the fare home at night.\n\nOf last year's scholarship students, seven of eight finished and five are working as developers.\n\nWe will post an update at the end of each term with who is still enrolled.",
    "spending": [
      [
        "Tuition, ten students",
        25
      ],
      [
        "Refurbished laptops",
        20
      ],
      [
        "Bus passes, six months",
        10
      ]
    ],
    "donations": [
      [
        4,
        "Pay it forward",
        10
      ],
      [
        0.5,
        null,
        22
      ],
      [
        1,
        "From a former student",
        41
      ],
      [
        12,
        null,
        77
      ],
      [
        2,
        null,
        130
      ],
      [
        0.75,
        "Karibu",
        180
      ]
    ],
    "address": "tdash1zzddjtu0feq5lgx9rs2g3v7gl45ts28yq9en0fv47gsjcuduqdql54h2efphrtqvkpg0sdgu7ew2q",
    "viewingKey": "1ff82c6ba98da42da1771fef5fe389e1b8c8036c5fe4c3c3ad2bf88f2419aaa387cd9345d57d80164978f2403514b6520e4574f53832bff0a4c2ed3ee8d7c428"
  }
];
