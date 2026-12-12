// Generated from the live catalogue on 2026-12-12 (read-only query).
// The public landing page cannot call the signed-in catalogue API, so the
// school list and course counts are bundled. Regenerate after catalogue changes.

export type LandingSchool = { id: string; abbr: string; name: string; courses: number; codes: string[] };
export type LandingCampus = { name: string; city: string; schools: LandingSchool[] };

export const landingTotals = { campuses: 8, schools: 27, courses: 3507 } as const;

export const landingCampuses: LandingCampus[] = [
  {
    "name": "H-12",
    "city": "Islamabad",
    "schools": [
      {
        "id": "78d4f5e5-82ec-4cec-84f1-c5ebf979be69",
        "abbr": "SEECS",
        "name": "School of Electrical Engineering and Computer Science",
        "courses": 323,
        "codes": [
          "CS-107",
          "CS-108",
          "CS-110"
        ]
      },
      {
        "id": "757df957-9dc8-429b-8c3a-7aed5f3a3f32",
        "abbr": "S3H",
        "name": "School of Social Sciences and Humanities",
        "courses": 243,
        "codes": [
          "PSY-101",
          "PSY-102",
          "PSY-104"
        ]
      },
      {
        "id": "814f9ab1-dec9-4e0e-9e5f-b39ee8a7a03f",
        "abbr": "SNS",
        "name": "School of Natural Sciences",
        "courses": 238,
        "codes": [
          "CH-101",
          "CH-111",
          "CH-115"
        ]
      },
      {
        "id": "9f577baf-bf01-40a9-ad4f-77f0a87e24c7",
        "abbr": "SMME",
        "name": "School of Mechanical and Manufacturing Engineering",
        "courses": 205,
        "codes": [
          "ME-105",
          "ME-111",
          "ME-113"
        ]
      },
      {
        "id": "e0910009-c70d-47cc-b168-da916f9672f1",
        "abbr": "SCEE",
        "name": "School of Civil and Environmental Engineering",
        "courses": 187,
        "codes": [
          "ENS-101",
          "ENS-103",
          "ENS-111"
        ]
      },
      {
        "id": "3edbd402-9572-498b-a81d-15e655af91a3",
        "abbr": "SADA",
        "name": "School of Art, Design and Architecture",
        "courses": 164,
        "codes": [
          "ARCH-101",
          "ARCH-102",
          "ARCH-103"
        ]
      },
      {
        "id": "1ade084d-066d-4944-a63e-5557abd3ac9c",
        "abbr": "ASAB",
        "name": "Atta-Ur-Rahman School of Applied Biosciences",
        "courses": 159,
        "codes": [
          "FST-101",
          "FST-102",
          "FST-103"
        ]
      },
      {
        "id": "8cc5ebe0-4c41-4fbf-b0ea-cbb718924d3a",
        "abbr": "SCME",
        "name": "School of Chemical and Materials Engineering",
        "courses": 136,
        "codes": [
          "CHE-101",
          "CHE-103",
          "CHE-115"
        ]
      },
      {
        "id": "c322556d-c3eb-4f26-9897-a47917fe3e1f",
        "abbr": "NBS",
        "name": "NUST Business School",
        "courses": 125,
        "codes": [
          "THM-101",
          "THM-201",
          "THM-202"
        ]
      },
      {
        "id": "08e050b2-c4d8-449f-a705-f4e8d13395ec",
        "abbr": "NSHS",
        "name": "NUST School of Health Sciences",
        "courses": 117,
        "codes": [
          "HND-103",
          "HND-116",
          "HND-117"
        ]
      },
      {
        "id": "53b7fde6-1a8c-4214-87b4-16df8a2e20ad",
        "abbr": "SINES",
        "name": "School of Interdisciplinary Engineering and Sciences",
        "courses": 69,
        "codes": [
          "BI-101",
          "BI-102",
          "BI-301"
        ]
      },
      {
        "id": "152f7890-6eda-4032-b96c-3b45fbdd6dbd",
        "abbr": "USPCAS-E",
        "name": "US-Pakistan Center for Advanced Studies in Energy",
        "courses": 66,
        "codes": [
          "ENR-102",
          "ENR-105",
          "ENR-113"
        ]
      },
      {
        "id": "de84cc41-91cb-49dc-b9df-31ad146a55f3",
        "abbr": "JSPPL",
        "name": "Jinnah School of Public Policy and Leadership",
        "courses": 59,
        "codes": [
          "GPA-101",
          "GPA-203",
          "GPA-204"
        ]
      },
      {
        "id": "aefcb853-834e-4eaf-9e57-a0627744cf3c",
        "abbr": "NLS",
        "name": "NUST Law School",
        "courses": 58,
        "codes": [
          "LLB-111",
          "LLB-112",
          "LLB-115"
        ]
      },
      {
        "id": "fb13eb59-8e52-46f4-b646-c991a028c58c",
        "abbr": "RIMMS",
        "name": "Research Institute for Microwave and Millimeter-Wave Studies",
        "courses": 3,
        "codes": [
          "EE-841",
          "EE-843",
          "EE-844"
        ]
      },
      {
        "id": "ecf5c49e-7d4a-48c0-96e1-e71fc4f45566",
        "abbr": "CIPS",
        "name": "Centre for International Peace and Stability",
        "courses": 3,
        "codes": [
          "PCS-801",
          "PCS-802",
          "PCS-803"
        ]
      },
      {
        "id": "fd98a429-1482-4724-9660-e25d23b919a5",
        "abbr": "IGIS",
        "name": "Institute of Geographical Information Systems",
        "courses": 3,
        "codes": [
          "GIE-100",
          "GIE-103",
          "GIE-104"
        ]
      },
      {
        "id": "72259126-c803-4a22-b179-29a2fd345871",
        "abbr": "IESE",
        "name": "Institute of Environmental Sciences and Engineering",
        "courses": 3,
        "codes": [
          "HU-114"
        ]
      },
      {
        "id": "fb672854-c5bb-4c39-a92f-676ec9ea2c56",
        "abbr": "NICE",
        "name": "NUST Institute of Civil Engineering",
        "courses": 3,
        "codes": [
          "CE-112",
          "CE-115"
        ]
      }
    ]
  },
  {
    "name": "PNEC Campus",
    "city": "Karachi",
    "schools": [
      {
        "id": "d9c44e69-4e0c-4e44-9e5d-fde0cdc1b83e",
        "abbr": "PNEC",
        "name": "Pakistan Navy Engineering College",
        "courses": 428,
        "codes": [
          "ME-100",
          "ME-102",
          "ME-105"
        ]
      }
    ]
  },
  {
    "name": "Balochistan Campus",
    "city": "Quetta",
    "schools": [
      {
        "id": "083a415a-5e4f-4aee-8a8c-dd6375757bb5",
        "abbr": "NBC",
        "name": "NUST Balochistan Campus",
        "courses": 215,
        "codes": [
          "CS-108",
          "CS-110",
          "CS-112"
        ]
      }
    ]
  },
  {
    "name": "CEME Campus",
    "city": "Rawalpindi",
    "schools": [
      {
        "id": "7b7cd9d9-2c2e-4122-b5ef-dd9584a809f8",
        "abbr": "CEME",
        "name": "College of Electrical and Mechanical Engineering",
        "courses": 284,
        "codes": [
          "ME-100",
          "ME-105",
          "ME-109"
        ]
      }
    ]
  },
  {
    "name": "NIPCONS Campus",
    "city": "Rawalpindi",
    "schools": [
      {
        "id": "0b1fd827-b0f8-4ffd-bd87-1f37c4ce5873",
        "abbr": "NIPCONS",
        "name": "NUST Institute of Peace and Conflict Studies",
        "courses": 3,
        "codes": []
      }
    ]
  },
  {
    "name": "Rawalpindi Cantonment",
    "city": "Rawalpindi",
    "schools": [
      {
        "id": "7a7cfa88-c1d7-4c2b-afc9-a5c35298191d",
        "abbr": "MCS",
        "name": "Military College of Signals",
        "courses": 230,
        "codes": [
          "CS-107",
          "CS-110",
          "CS-114"
        ]
      }
    ]
  },
  {
    "name": "CAE Campus",
    "city": "Risalpur",
    "schools": [
      {
        "id": "f27d83e1-65eb-441d-95c1-a777200313a6",
        "abbr": "CAE",
        "name": "College of Aeronautical Engineering",
        "courses": 96,
        "codes": [
          "AV-102",
          "AV-203",
          "AV-204"
        ]
      }
    ]
  },
  {
    "name": "MCE Campus",
    "city": "Risalpur",
    "schools": [
      {
        "id": "cf0e388a-df63-41e7-9b55-36b64321e261",
        "abbr": "MCE",
        "name": "Military College of Engineering",
        "courses": 83,
        "codes": [
          "CE-102",
          "CE-103",
          "CE-112"
        ]
      },
      {
        "id": "5f34a0cc-6b3c-443c-9311-3b684816ba2b",
        "abbr": "NIT",
        "name": "National Institute of Transportation",
        "courses": 4,
        "codes": [
          "CE-860",
          "CE-862",
          "CE-863"
        ]
      }
    ]
  }
];
