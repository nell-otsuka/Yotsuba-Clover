import { MediaItem, ReleaseCandidate, ScheduleEvent, ServiceHealth } from '../types';

export const INITIAL_MEDIA: MediaItem[] = [
  {
    "id": "madoka-s1",
    "tmdbId": 39218,
    "category": "anime",
    "format": "anime-series",
    "title": "Puella Magi Madoka Magica",
    "year": "2011",
    "rating": 8.1,
    "poster": "https://image.tmdb.org/t/p/w500/9Leopb4OB9j9FkP5JNHRZZlPPdg.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
    "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school, is one of those who lives such a life. One day, she had a very magical encounter. She doesn't know if it happened by chance or by fate yet. This is a fateful encounter that can change her destiny. This is a beginning of the new story of the magical witch girls.",
    "genres": [
      "Animation",
      "Drama",
      "Sci-Fi & Fantasy"
    ],
    "runtimeMin": 25,
    "episodesCount": 12,
    "seasonsCount": 1,
    "releaseStatus": "Ended",
    "studio": "SHAFT",
    "libraryStatus": "ready",
    "inWatchlist": true,
    "sizeGB": 20.9,
    "audioLabel": "JP Â· Dual",
    "subtitleLabel": "EN ASS (MTBB)",
    "resumeMinutes": 11,
    "resumeEpisode": 3,
    "cast": [
      {
        "name": "Aoi Yuki",
        "character": "Madoka Kaname (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/a5Mkd66GV1l3c9bZZtnvjUf33T2.jpg"
      },
      {
        "name": "Chiwa Saito",
        "character": "Homura Akemi (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/jxWuA4K0ZPkOQMeIgLlzaHSkgiV.jpg"
      },
      {
        "name": "Eri Kitamura",
        "character": "Sayaka Miki (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/6aclsUgkBYm0868ZDyqegGHKTZt.jpg"
      },
      {
        "name": "Ai Nonaka",
        "character": "Kyoko Sakura (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/gEZVaoDeVK04HCmv0dJr6MGO9Se.jpg"
      },
      {
        "name": "Emiri Kato",
        "character": "Kyubey (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/m0zqjeg65sEe5TTy4mKqgwXVipI.jpg"
      },
      {
        "name": "Yuko Goto",
        "character": "Junko Kaname (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/1VqFJ6oLDQAtSZHHj675QBTDqFD.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "I First Met Her in a Dream... or Something",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-01-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 2,
        "title": "That Would Be Truly Wonderful",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-02-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 3,
        "title": "I'm Not Afraid of Anything Anymore",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-03-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "progressPct": 44,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 4,
        "title": "Miracles and Magic Are Real",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-04-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 5,
        "title": "There's No Way I'll Ever Regret It",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-05-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 6,
        "title": "This Just Can't Be Right",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-06-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 7,
        "title": "Can You Face Your True Feelings?",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-07-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 8,
        "title": "I Was Stupid... So Stupid",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-08-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 9,
        "title": "I'd Never Allow That to Happen",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-09-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 10,
        "title": "I Won't Rely on Anyone Anymore",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-10-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 11,
        "title": "The Only Thing I Have Left to Guide Me",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-11-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 12,
        "title": "My Very Best Friend",
        "overview": "She has a loving family and best friends, laughs and cries from time to time... Madoka Kaname, an eighth grader of Mitakihara middle school,...",
        "durationMin": 25,
        "airDate": "2011-12-14",
        "still": "https://image.tmdb.org/t/p/w780/uyGH4YtKi7iSyAxKWLFdQWc7oXT.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      }
    ]
  },
  {
    "id": "madoka-m3",
    "tmdbId": 212162,
    "category": "anime",
    "format": "anime-movie",
    "title": "Puella Magi Madoka Magica the Movie -Rebellion-",
    "year": "2013",
    "rating": 7.8,
    "poster": "https://image.tmdb.org/t/p/w500/68cts97TtCXcAlimoAHrHlQUNfn.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/tjWDJoTul5wn6BpnMH4ZWVcFWfx.jpg",
    "overview": "Following Madoka's rewriting of the universe, sacrificing herself and her happy normal days to save all magical girls from the cruel fate that awaited them by wiping witches out of existence, the despair still manifest into creatures known as nightmares. Magical girl Homura Akemi continues to fight alone in the hope that she will be able to see Madoka smile again.",
    "genres": [
      "Mystery",
      "Animation",
      "Fantasy"
    ],
    "runtimeMin": 117,
    "releaseStatus": "Released",
    "studio": "SHAFT",
    "libraryStatus": "ready",
    "inWatchlist": true,
    "sizeGB": 12.1,
    "audioLabel": "JP Â· Dual",
    "subtitleLabel": "EN ASS (MTBB)",
    "resumeMinutes": 41,
    "cast": [
      {
        "name": "Aoi Yuki",
        "character": "Madoka Kaname (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/a5Mkd66GV1l3c9bZZtnvjUf33T2.jpg"
      },
      {
        "name": "Chiwa Saito",
        "character": "Homura Akemi (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/jxWuA4K0ZPkOQMeIgLlzaHSkgiV.jpg"
      },
      {
        "name": "Eri Kitamura",
        "character": "Sayaka Miki (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/6aclsUgkBYm0868ZDyqegGHKTZt.jpg"
      },
      {
        "name": "Kaori Mizuhashi",
        "character": "Mami Tomoe (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/eDhVZ9en7T4lvsQ99OkRizroSQd.jpg"
      },
      {
        "name": "Ai Nonaka",
        "character": "Kyoko Sakura (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/gEZVaoDeVK04HCmv0dJr6MGO9Se.jpg"
      },
      {
        "name": "Kana Asumi",
        "character": "Nagisa Momoe (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/5GroiCPTO6PcYaZQXTGWltoT1kq.jpg"
      }
    ]
  },
  {
    "id": "mononoke",
    "tmdbId": 128,
    "category": "anime",
    "format": "anime-movie",
    "title": "Princess Mononoke",
    "year": "1997",
    "rating": 8.3,
    "poster": "https://image.tmdb.org/t/p/w500/cMYCDADoLKLbB83g4WnJegaZimC.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/gl0jzn4BupSbL2qMVeqrjKkF9Js.jpg",
    "overview": "Ashitaka, a prince of the disappearing Emishi people, is cursed by a demonized boar god and must journey to the west to find a cure. Along the way, he encounters San, a young human woman fighting to protect the forest, and Lady Eboshi, who is trying to destroy it. Ashitaka must find a way to bring balance to this conflict.",
    "genres": [
      "Adventure",
      "Fantasy",
      "Animation"
    ],
    "runtimeMin": 134,
    "releaseStatus": "Released",
    "studio": "Studio Ghibli",
    "libraryStatus": "ready",
    "inWatchlist": false,
    "sizeGB": 5.3,
    "audioLabel": "JP Â· Dual",
    "subtitleLabel": "EN / FR ASS",
    "cast": [
      {
        "name": "Yoji Matsuda",
        "character": "Ashitaka (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/42WeHwCymsgJh3mLAyknCdRcef8.jpg"
      },
      {
        "name": "Yuriko Ishida",
        "character": "San / Kaya (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/cADoBCi603Chz2IaxcwWT2mNwCf.jpg"
      },
      {
        "name": "Yuko Tanaka",
        "character": "Eboshi Gozen (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/fMonAnp3OQ16FmGy5SGhEJRcuVI.jpg"
      },
      {
        "name": "Kaoru Kobayashi",
        "character": "Jikobo (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/pJSt6nRgcIsli0hw2aOCzc2l622.jpg"
      },
      {
        "name": "Masahiko Nishimura",
        "character": "Kouroku (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/qk7nO5RWFr2f3VeJNpf7sgsbsXR.jpg"
      },
      {
        "name": "Tsunehiko Kamijou",
        "character": "Gonza (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/v2poQi0qYEWdTaMf2pVTWmcdwZp.jpg"
      }
    ]
  },
  {
    "id": "frieren",
    "tmdbId": 209867,
    "category": "anime",
    "format": "anime-series",
    "title": "Frieren: Beyond Journey's End",
    "year": "2023",
    "rating": 8.8,
    "poster": "https://image.tmdb.org/t/p/w500/dqZENchTd7lp5zht7BdlqM7RBhD.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
    "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and the elven mage Frieren comes face to face with humanity's mortality. She takes on a new apprentice and promises to fulfill old friends' dying wishes. Can an elven mind make peace with the nature of life and death? Frieren embarks on her quest to find out.",
    "genres": [
      "Animation",
      "Action & Adventure",
      "Drama",
      "Sci-Fi & Fantasy"
    ],
    "runtimeMin": 25,
    "episodesCount": 38,
    "seasonsCount": 2,
    "releaseStatus": "Returning Series",
    "studio": "Madhouse",
    "libraryStatus": "ready",
    "inWatchlist": true,
    "sizeGB": 18.4,
    "audioLabel": "JP Â· Dual",
    "subtitleLabel": "EN ASS",
    "cast": [
      {
        "name": "Atsumi Tanezaki",
        "character": "Frieren (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/6tM8GU7QvrdUCvR4kxqVUZivtvO.jpg"
      },
      {
        "name": "Kana Ichinose",
        "character": "Fern (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/hBJx5tpLA2vkXqfkPZosGjW4e8C.jpg"
      },
      {
        "name": "Chiaki Kobayashi",
        "character": "Stark (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/o0XZFXc50z28ICUpvfZ1QcTL2Yt.jpg"
      },
      {
        "name": "Nobuhiko Okamoto",
        "character": "Himmel (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/7s1K2yQVF5iIWILaOfG7QrMZkXA.jpg"
      },
      {
        "name": "Hiroki Touchi",
        "character": "Heiter (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/bU2vogWmnTWiQEwUADWlnBqAPhJ.jpg"
      },
      {
        "name": "Yoji Ueda",
        "character": "Eisen (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/fHvIfE0Q7ab0DFlkNVFcXvTKX9y.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "The Journey's End",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-01-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 2,
        "title": "It Didn't Have to Be Magic...",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-02-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 3,
        "title": "Killing Magic",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-03-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 4,
        "title": "The Land Where Souls Rest",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-04-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)",
        "progressPct": 56
      },
      {
        "season": 1,
        "number": 5,
        "title": "Phantoms of the Dead",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-05-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 6,
        "title": "The Hero of the Village",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-06-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 7,
        "title": "Like a Fairy Tale",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-07-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 8,
        "title": "Frieren the Slayer",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-08-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 9,
        "title": "Aura the Guillotine",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-09-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 10,
        "title": "A Powerful Mage",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-10-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 11,
        "title": "Winter in the Northern Lands",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-11-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 1,
        "number": 12,
        "title": "A Real Hero",
        "overview": "After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and ...",
        "durationMin": 25,
        "airDate": "2023-12-14",
        "still": "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN ASS (MTBB)"
      },
      {
        "season": 2,
        "number": 1,
        "title": "Shall We Go, Then?",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 2,
        "title": "The Hero of the South",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 3,
        "title": "A Place She Liked",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 4,
        "title": "Someone Elseâ€™s Home",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 5,
        "title": "Logistics in the Northern Plateau",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 6,
        "title": "Subjugation Request",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 7,
        "title": "Divine Revolte",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 8,
        "title": "A Magnificent End",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 9,
        "title": "The Sword Village",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 10,
        "title": "Across the Snowy Pass",
        "overview": "Frieren, Fern, and Stark continue northward through the perilous Northern Plateau toward Aureole, facing ancient demons and quiet memories of Himmel.",
        "durationMin": 25,
        "airDate": "2026-10-16",
        "still": "https://image.tmdb.org/t/p/w1280/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg",
        "downloaded": false,
        "watched": false
      }
    ],
    "resumeSeason": 1,
    "resumeEpisode": 4,
    "resumeMinutes": 14
  },
  {
    "id": "steinsgate",
    "tmdbId": 42509,
    "category": "anime",
    "format": "anime-series",
    "title": "Steins;Gate",
    "year": "2011",
    "rating": 8.5,
    "poster": "https://image.tmdb.org/t/p/w500/96R4bV7dB8ramaWceNKsxvJgCUd.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
    "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an organization named SERN who has been doing their own research on time travel tracks them down and now the characters have to find a way to avoid being captured by them.",
    "genres": [
      "Animation",
      "Sci-Fi & Fantasy",
      "Mystery",
      "Comedy"
    ],
    "runtimeMin": 24,
    "episodesCount": 24,
    "seasonsCount": 1,
    "releaseStatus": "Ended",
    "studio": "White Fox",
    "libraryStatus": "saved",
    "inWatchlist": true,
    "audioLabel": "JP",
    "subtitleLabel": "EN ASS",
    "cast": [
      {
        "name": "Mamoru Miyano",
        "character": "Rintaro Okabe (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/nuok8ueG7k9hPZ09Tpr8e7Qn0ah.jpg"
      },
      {
        "name": "Asami Imai",
        "character": "Kurisu Makise (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/6Ff0ilLyKLQOMMdqqqiuK3U9VSb.jpg"
      },
      {
        "name": "Kana Hanazawa",
        "character": "Mayuri Shiina (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/mXdG6dBVQPJE7c1bnN72DHigP6F.jpg"
      },
      {
        "name": "Tomokazu Seki",
        "character": "Itaru Hashida (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/jGQC9KkfNMh2wBgizw81GLX2KN2.jpg"
      },
      {
        "name": "Yukari Tamura",
        "character": "Suzuha Amane (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/AigHQPetpcKee62ekHsYFSpQeWE.jpg"
      },
      {
        "name": "Haruko Momoi",
        "character": "Faris Nyan-Nyan (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/cDjilVOYTQVhId9xmSLIrbk570W.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "Episode 1",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-01-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 2,
        "title": "Episode 2",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-02-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 3,
        "title": "Episode 3",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-03-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 4,
        "title": "Episode 4",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-04-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 5,
        "title": "Episode 5",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-05-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 6,
        "title": "Episode 6",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-06-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 7,
        "title": "Episode 7",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-07-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 8,
        "title": "Episode 8",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-08-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 9,
        "title": "Episode 9",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-09-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 10,
        "title": "Episode 10",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-10-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 11,
        "title": "Episode 11",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-11-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 12,
        "title": "Episode 12",
        "overview": "A group of friends have customized their microwave so that it can send text messages to the past. As they perform different experiments, an ...",
        "durationMin": 24,
        "airDate": "2011-12-14",
        "still": "https://image.tmdb.org/t/p/w780/36Ech63X2KU8JUXIBAo167kIC2k.jpg",
        "downloaded": false,
        "watched": false
      }
    ]
  },
  {
    "id": "dandadan",
    "tmdbId": 240411,
    "category": "anime",
    "format": "anime-series",
    "title": "Dan Da Dan",
    "year": "2024",
    "rating": 8.5,
    "poster": "https://image.tmdb.org/t/p/w500/6qfZAOEUFIrbUH3JvePclx1nXzz.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
    "overview": "In a bet to prove whether ghosts or aliens exist, two high schoolers face terrifying paranormal threats, gain superpowers and maybe even fall in love?!",
    "genres": [
      "Animation",
      "Action & Adventure",
      "Comedy",
      "Sci-Fi & Fantasy"
    ],
    "runtimeMin": 24,
    "episodesCount": 24,
    "seasonsCount": 2,
    "releaseStatus": "Returning Series",
    "studio": "Science SARU",
    "libraryStatus": "downloading",
    "inWatchlist": true,
    "audioLabel": "JP",
    "subtitleLabel": "EN ASS",
    "cast": [
      {
        "name": "Shion Wakayama",
        "character": "Momo Ayase (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/b697ggFreuliEfl4TjLgxhJCQXr.jpg"
      },
      {
        "name": "Natsuki Hanae",
        "character": "Ken 'Okarun' Takakura (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/alTb0DlcPIbcwM08WSmxFai58sd.jpg"
      },
      {
        "name": "Mayumi Tanaka",
        "character": "Turbo Granny (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/by4t1tYtEXsfbFj9TvOjozBmQla.jpg"
      },
      {
        "name": "Nana Mizuki",
        "character": "Seiko (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/rQBo7HyjTIqeB7hIofb7uJFhiVs.jpg"
      },
      {
        "name": "Ayane Sakura",
        "character": "Aira Shiratori (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/yPbTmntASE9psPIMhNGU5oo6vIH.jpg"
      },
      {
        "name": "Kaori Maeda",
        "character": "Miko (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/nj0DsfJ5tL96HlXvzThj7R022f2.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "That's How Love Starts, Ya Know!",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 2,
        "title": "That's a Space Alien, Ain't It?!",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 3,
        "title": "It's a Granny vs. Granny Clash!",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 4,
        "title": "Kicking Turbo Grannyâ€™s Ass",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 5,
        "title": "Like, Where Are Your Balls?!",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 6,
        "title": "A Dangerous Woman Arrives",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 7,
        "title": "To a Kinder World",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 8,
        "title": "I've Got This Funny Feeling",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 9,
        "title": "Merge! Serpo Dover Demon Nessie!",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 10,
        "title": "Have You Ever Seen a Cattle Mutilation?",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-10-16",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 11,
        "title": "First Love",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-11-17",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 12,
        "title": "Let's Go to the Cursed House",
        "overview": "Momo and Okarun clash with Turbo Granny, Serpo aliens, and bizarre urban legends as their supernatural bet spirals out of control.",
        "durationMin": 24,
        "airDate": "2024-12-18",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 1,
        "title": "The Secret of the Cursed House",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 2,
        "title": "The Evil Eye Awakens",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 3,
        "title": "You Won't Get Away with This!",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 4,
        "title": "Thatâ€™s Way Too Ingenious",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 5,
        "title": "I Wanna Eat Crab",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 6,
        "title": "We Became a Family",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 7,
        "title": "Feeling Kinda Gloomy",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 8,
        "title": "You Can Do It, Okarun!",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 9,
        "title": "Build a Great Kinta",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 10,
        "title": "Clash! Space Kaiju vs. Giant Robot!",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-10-16",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 11,
        "title": "Itâ€™s a Kaiju",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-11-17",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 12,
        "title": "The Next Chapter Begins",
        "overview": "Momo, Okarun, and Jiji confront the Evil Eye buried beneath the hot spring town.",
        "durationMin": 24,
        "airDate": "2025-12-18",
        "still": "https://image.tmdb.org/t/p/w1280/uNTrRKIOyKYISthoeizghtXPEOK.jpg",
        "downloaded": false,
        "watched": false
      }
    ],
    "sizeGB": 11.2,
    "downloadProgress": 58,
    "downloadSpeedMBs": 26.8,
    "downloadEtaMin": 3,
    "downloadSeeds": 142,
    "downloadRelease": "[SubsPlease] Dan Da Dan S01 Batch (1080p WEB-DL)"
  },
  {
    "id": "yurucamp",
    "tmdbId": 76121,
    "category": "anime",
    "format": "anime-series",
    "title": "DARLING in the FRANXX",
    "year": "2018",
    "rating": 8.5,
    "poster": "https://image.tmdb.org/t/p/w500/m6R8gI3brohD6izeVCXFmuGeV2m.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
    "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, Mistilteinn, otherwise known as the â€œBirdcage.â€ That is where the children live... Their only mission in life was the fight. Their enemies are the mysterious giant organisms known as Kyoryu. The children operate robots known as FRANXX in order to face these still unseen enemies. Among them was a boy who was once called a child prodigy: Code number 016, Hiro. One day, a mysterious girl called Zero Two appears in front of Hiro. â€œIâ€™ve found you, my Darling.â€",
    "genres": [
      "Animation",
      "Drama",
      "Sci-Fi & Fantasy",
      "Comedy"
    ],
    "runtimeMin": 24,
    "episodesCount": 24,
    "seasonsCount": 1,
    "releaseStatus": "Ended",
    "studio": "TRIGGER",
    "libraryStatus": "saved",
    "inWatchlist": true,
    "audioLabel": "JP",
    "subtitleLabel": "EN ASS",
    "cast": [
      {
        "name": "Yuto Uemura",
        "character": "Hiro (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/boQMSI9WA5x2LYDEsiq0udeKMNe.jpg"
      },
      {
        "name": "Haruka Tomatsu",
        "character": "Zero Two (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/geVvuA2zMGE5xzfc20aDelJSelu.jpg"
      },
      {
        "name": "Kana Ichinose",
        "character": "Ichigo (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/hBJx5tpLA2vkXqfkPZosGjW4e8C.jpg"
      },
      {
        "name": "Yuuichirou Umehara",
        "character": "Gorou (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/lScrvZi4tKKpk3PbnIjLVjHVNJn.jpg"
      },
      {
        "name": "Nanami Yamashita",
        "character": "Miku (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/m2AhWgQg1pwX10JcNizjNOluYRF.jpg"
      },
      {
        "name": "Saori Hayami",
        "character": "Kokoro (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/gLv9lO7dlUbIsmyJUvgegqAAXki.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "Episode 1",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-01-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 2,
        "title": "Episode 2",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-02-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 3,
        "title": "Episode 3",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-03-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 4,
        "title": "Episode 4",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-04-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 5,
        "title": "Episode 5",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-05-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 6,
        "title": "Episode 6",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-06-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 7,
        "title": "Episode 7",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-07-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 8,
        "title": "Episode 8",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-08-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 9,
        "title": "Episode 9",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-09-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 10,
        "title": "Episode 10",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-10-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 11,
        "title": "Episode 11",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-11-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 12,
        "title": "Episode 12",
        "overview": "The distant future: Humanity established the mobile fort city, Plantation, upon the ruined wasteland. Within the city were pilot quarters, M...",
        "durationMin": 24,
        "airDate": "2018-12-14",
        "still": "https://image.tmdb.org/t/p/w780/tKh3pc5MEjCIGV7hSJX76qi8aGA.jpg",
        "downloaded": false,
        "watched": false
      }
    ]
  },
  {
    "id": "yourname",
    "tmdbId": 372058,
    "category": "anime",
    "format": "anime-movie",
    "title": "Your Name.",
    "year": "2016",
    "rating": 8.5,
    "poster": "https://image.tmdb.org/t/p/w500/vfJFJPepRKapMd5G2ro7klIRysq.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/mMtUybQ6hL24FXo0F3Z4j2KG7kZ.jpg",
    "overview": "High schoolers Mitsuha and Taki are complete strangers living separate lives. But one night, they suddenly switch places. Mitsuha wakes up in Takiâ€™s body, and he in hers. This bizarre occurrence continues to happen randomly, and the two must adjust their lives around each other.",
    "genres": [
      "Animation",
      "Romance",
      "Drama"
    ],
    "runtimeMin": 106,
    "releaseStatus": "Released",
    "studio": "CoMix Wave Films",
    "libraryStatus": "saved",
    "inWatchlist": true,
    "audioLabel": "JP",
    "subtitleLabel": "EN ASS",
    "cast": [
      {
        "name": "Ryunosuke Kamiki",
        "character": "Taki Tachibana (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/ut7ewXjdgUmgkhJ1EtbOo9tbc7s.jpg"
      },
      {
        "name": "Mone Kamishiraishi",
        "character": "Mitsuha Miyamizu (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/cPydoy2sSqFDsbXeBPmzQGPmq0R.jpg"
      },
      {
        "name": "Ryo Narita",
        "character": "Katsuhiko Teshigawara (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/nuDFEGyuL4b1u5JUNee7WmJfgp3.jpg"
      },
      {
        "name": "Aoi Yuki",
        "character": "Sayaka Natori (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/a5Mkd66GV1l3c9bZZtnvjUf33T2.jpg"
      },
      {
        "name": "Nobunaga Shimazaki",
        "character": "Tsukasa Fujii (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/qke5rZusHsjSlvB0NKlJ5dQF5D.jpg"
      },
      {
        "name": "Kaito Ishikawa",
        "character": "Shinta Takagi (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/fzjIkotjUHHs3wgftM9tqdsG8ph.jpg"
      }
    ]
  },
  {
    "id": "spirited",
    "tmdbId": 129,
    "category": "anime",
    "format": "anime-movie",
    "title": "Spirited Away",
    "year": "2001",
    "rating": 8.5,
    "poster": "https://image.tmdb.org/t/p/w500/jUo8cNmU400WtZiJss45HNXlQ2e.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/mSDsSDwaP3E7dEfUPWy4J0djt4O.jpg",
    "overview": "A young girl, Chihiro, becomes trapped in a strange new world of spirits. When her parents undergo a mysterious transformation, she must call upon the courage she never knew she had to free her family.",
    "genres": [
      "Animation",
      "Family",
      "Fantasy",
      "Adventure"
    ],
    "runtimeMin": 125,
    "releaseStatus": "Released",
    "studio": "Studio Ghibli",
    "libraryStatus": "discover",
    "inWatchlist": false,
    "audioLabel": "JP",
    "subtitleLabel": "EN ASS",
    "cast": [
      {
        "name": "Rumi Hiiragi",
        "character": "Chihiro (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/nTKM4GgfkrZvAOFL55uhEuckt7M.jpg"
      },
      {
        "name": "Miyu Irino",
        "character": "Haku (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/8qEEhHUObNvGQr4e6eqLu5z4qTz.jpg"
      },
      {
        "name": "Mari Natsuki",
        "character": "Yubaba / Zeniba (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/MIFzUc77Sx57FQOZsoiGWEbpH2.jpg"
      },
      {
        "name": "Takashi Naito",
        "character": "Father (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/xwsm0ygjG79jLIogutwo6r64igy.jpg"
      },
      {
        "name": "Yasuko Sawaguchi",
        "character": "Mother (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/rWspusb13VeJowmctnniXYYTcqq.jpg"
      },
      {
        "name": "Tatsuya Gashuin",
        "character": "Aogaeru (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/fLqIdkShknsJmZy4EfBWuWyHN4C.jpg"
      }
    ]
  },
  {
    "id": "taxidriver",
    "tmdbId": 103,
    "category": "movies",
    "format": "movie",
    "title": "Taxi Driver",
    "year": "1976",
    "rating": 8.1,
    "poster": "https://image.tmdb.org/t/p/w500/ekstpH614fwDX8DUln1a2Opz0N8.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/9uddYYTNcLWpzUkl5iw1RUYhLhY.jpg",
    "overview": "Suffering from insomnia, disturbed loner Travis Bickle takes a job as a New York City cabbie, haunting the streets nightly, growing increasingly detached from reality as he dreams of cleaning up the filthy city.",
    "genres": [
      "Crime",
      "Drama"
    ],
    "runtimeMin": 114,
    "releaseStatus": "Released",
    "studio": "Bill/Phillips Productions",
    "libraryStatus": "ready",
    "inWatchlist": false,
    "sizeGB": 6.8,
    "audioLabel": "EN 5.1",
    "subtitleLabel": "EN SRT (Bazarr)",
    "resumeMinutes": 24,
    "cast": [
      {
        "name": "Robert De Niro",
        "character": "Travis Bickle",
        "profile": "https://image.tmdb.org/t/p/w185/cT8htcckIuyI1Lqwt1CvD02ynTh.jpg"
      },
      {
        "name": "Jodie Foster",
        "character": "Iris",
        "profile": "https://image.tmdb.org/t/p/w185/5emVgsLFlU6SmeBIFsF2Y7aqwtG.jpg"
      },
      {
        "name": "Cybill Shepherd",
        "character": "Betsy",
        "profile": "https://image.tmdb.org/t/p/w185/ci20y6ilSmiw759cUwQVheOqNaD.jpg"
      },
      {
        "name": "Harvey Keitel",
        "character": "Sport",
        "profile": "https://image.tmdb.org/t/p/w185/7P30hza1neYWW3r7rSQOC736K2Z.jpg"
      },
      {
        "name": "Peter Boyle",
        "character": "Wizard",
        "profile": "https://image.tmdb.org/t/p/w185/6TapQmC46mPDYrwm67tyJaEM97I.jpg"
      },
      {
        "name": "Leonard Harris",
        "character": "Charles Palantine",
        "profile": "https://image.tmdb.org/t/p/w185/aldnhNNMP8hZrq9cAcBE6pCVCCm.jpg"
      }
    ]
  },
  {
    "id": "rocky",
    "tmdbId": 1366,
    "category": "movies",
    "format": "movie",
    "title": "Rocky",
    "year": "1976",
    "rating": 7.8,
    "poster": "https://image.tmdb.org/t/p/w500/raayaQ9WTUGolsYHPWc2bGonu58.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/bacOuUnRBoAO1NjMfsAGX2EKRrS.jpg",
    "overview": "Rocky Balboa is a Philadelphia club fighter who seems to be going nowhere. But when a stroke of fate puts him in the ring with a world heavyweight champion, Rocky knows that it's his one shot at the big time â€” a once-in-a-lifetime opportunity to go the distance and come out a winner!",
    "genres": [
      "Drama"
    ],
    "runtimeMin": 119,
    "releaseStatus": "Released",
    "studio": "Winkler Films",
    "libraryStatus": "ready",
    "inWatchlist": true,
    "sizeGB": 2.3,
    "audioLabel": "EN 5.1",
    "subtitleLabel": "EN SRT (Bazarr)",
    "resumeMinutes": 14,
    "cast": [
      {
        "name": "Sylvester Stallone",
        "character": "Robert 'Rocky' Balboa",
        "profile": "https://image.tmdb.org/t/p/w185/gn3pDWthJqR0VDYGViGD3048og7.jpg"
      },
      {
        "name": "Talia Shire",
        "character": "Adrianna 'Adrian' Pennino",
        "profile": "https://image.tmdb.org/t/p/w185/oktJmlLeyYKBCWPNjHskDwAfjct.jpg"
      },
      {
        "name": "Burt Young",
        "character": "Paulie",
        "profile": "https://image.tmdb.org/t/p/w185/6QWnsSbjYog0D6hkPhg7Frty54D.jpg"
      },
      {
        "name": "Carl Weathers",
        "character": "Apollo",
        "profile": "https://image.tmdb.org/t/p/w185/9Tot1ywxTQA3vFCcAjyK6h9Dao3.jpg"
      },
      {
        "name": "Burgess Meredith",
        "character": "Mickey",
        "profile": "https://image.tmdb.org/t/p/w185/2ozNyIbHChcqIBANwvCDpUZGA9b.jpg"
      },
      {
        "name": "Thayer David",
        "character": "Jergens",
        "profile": "https://image.tmdb.org/t/p/w185/gAkmthly4dMu2Az8SNVWNSeRsYy.jpg"
      }
    ]
  },
  {
    "id": "alien",
    "tmdbId": 348,
    "category": "movies",
    "format": "movie",
    "title": "Alien",
    "year": "1979",
    "rating": 8.2,
    "poster": "https://image.tmdb.org/t/p/w500/vfrQk5IPloGg1v9Rzbh2Eg3VGyM.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/gZbcm1ADEXuxs1TsBVOBdk4heGI.jpg",
    "overview": "During its return to the earth, commercial spaceship Nostromo intercepts a distress signal from a distant planet. When a three-member team of the crew discovers a chamber containing thousands of eggs on the planet, a creature inside one of the eggs attacks an explorer. The entire crew is unaware of the impending nightmare set to descend upon them when the alien parasite planted inside its unfortunate host is birthed.",
    "genres": [
      "Horror",
      "Science Fiction"
    ],
    "runtimeMin": 117,
    "releaseStatus": "Released",
    "studio": "Brandywine Productions",
    "libraryStatus": "saved",
    "inWatchlist": true,
    "audioLabel": "EN",
    "subtitleLabel": "EN SRT",
    "cast": [
      {
        "name": "Tom Skerritt",
        "character": "Dallas",
        "profile": "https://image.tmdb.org/t/p/w185/oWFCyBLm1lsbsbT5Nmx3SPMaqFZ.jpg"
      },
      {
        "name": "Sigourney Weaver",
        "character": "Ripley",
        "profile": "https://image.tmdb.org/t/p/w185/wTSnfktNBLd6kwQxgvkqYw6vEon.jpg"
      },
      {
        "name": "Veronica Cartwright",
        "character": "Lambert",
        "profile": "https://image.tmdb.org/t/p/w185/1CiknHO8ssMM4bWPsIMMzCTVHeB.jpg"
      },
      {
        "name": "Harry Dean Stanton",
        "character": "Brett",
        "profile": "https://image.tmdb.org/t/p/w185/9zOTpVMwMHNjPFBNoPy9vOBT1NC.jpg"
      },
      {
        "name": "John Hurt",
        "character": "Kane",
        "profile": "https://image.tmdb.org/t/p/w185/bjNSzt1d7uK3q5PbtFXUJrRt4qg.jpg"
      },
      {
        "name": "Ian Holm",
        "character": "Ash",
        "profile": "https://image.tmdb.org/t/p/w185/cOJDgvgj4nMec6Inzj1H5nugTO5.jpg"
      }
    ]
  },
  {
    "id": "br2049",
    "tmdbId": 335984,
    "category": "movies",
    "format": "movie",
    "title": "Blade Runner 2049",
    "year": "2017",
    "rating": 7.6,
    "poster": "https://image.tmdb.org/t/p/w500/gajva2L0rPYkEWjzgFlBXCAVBE5.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/gNdLJU9TxrpGx4dkZidjys3fyy0.jpg",
    "overview": "Thirty years after the events of the first film, a new blade runner, LAPD Officer K, unearths a long-buried secret that has the potential to plunge what's left of society into chaos. K's discovery leads him on a quest to find Rick Deckard, a former LAPD blade runner who has been missing for 30 years.",
    "genres": [
      "Science Fiction",
      "Drama"
    ],
    "runtimeMin": 164,
    "releaseStatus": "Released",
    "studio": "Alcon Entertainment",
    "libraryStatus": "downloading",
    "inWatchlist": true,
    "sizeGB": 7.4,
    "audioLabel": "EN 5.1",
    "subtitleLabel": "EN SRT",
    "downloadProgress": 38,
    "downloadSpeedMBs": 11.8,
    "downloadEtaMin": 6,
    "downloadSeeds": 84,
    "downloadRelease": "Blade.Runner.2049.2017.1080p.BluRay.DD5.1.x264-BHDStudio",
    "cast": [
      {
        "name": "Ryan Gosling",
        "character": "'K'",
        "profile": "https://image.tmdb.org/t/p/w185/9VNFtyuhEe1yx2uG5ZIjF4EFbLS.jpg"
      },
      {
        "name": "Harrison Ford",
        "character": "Rick Deckard",
        "profile": "https://image.tmdb.org/t/p/w185/pjBMJVPpcZK23Vt1nzr1zEBTWrP.jpg"
      },
      {
        "name": "Ana de Armas",
        "character": "Joi",
        "profile": "https://image.tmdb.org/t/p/w185/ngHnBOofQzCO3AvMyuW3UMRWg1B.jpg"
      },
      {
        "name": "Dave Bautista",
        "character": "Sapper Morton",
        "profile": "https://image.tmdb.org/t/p/w185/snk6JiXOOoRjPtHU5VMoy6qbd32.jpg"
      },
      {
        "name": "Robin Wright",
        "character": "Lieutenant Joshi",
        "profile": "https://image.tmdb.org/t/p/w185/d3rIv0y2p0jMsQ7ViR7O1606NZa.jpg"
      },
      {
        "name": "Sylvia Hoeks",
        "character": "Luv",
        "profile": "https://image.tmdb.org/t/p/w185/wKC9LgqgJRCXuzs1kUKaK7Uicv.jpg"
      }
    ]
  },
  {
    "id": "dune2",
    "tmdbId": 693134,
    "category": "movies",
    "format": "movie",
    "title": "Dune: Part Two",
    "year": "2024",
    "rating": 8.1,
    "poster": "https://image.tmdb.org/t/p/w500/6izwz7rsy95ARzTR3poZ8H6c5pp.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/eZ239CUp1d6OryZEBPnO2n87gMG.jpg",
    "overview": "Follow the mythic journey of Paul Atreides as he unites with Chani and the Fremen while on a path of revenge against the conspirators who destroyed his family. Facing a choice between the love of his life and the fate of the known universe, Paul endeavors to prevent a terrible future only he can foresee.",
    "genres": [
      "Science Fiction",
      "Adventure"
    ],
    "runtimeMin": 167,
    "releaseStatus": "Released",
    "studio": "Legendary Pictures",
    "libraryStatus": "saved",
    "inWatchlist": true,
    "audioLabel": "EN",
    "subtitleLabel": "EN SRT",
    "cast": [
      {
        "name": "TimothÃ©e Chalamet",
        "character": "Paul Atreides",
        "profile": "https://image.tmdb.org/t/p/w185/dFxpwRpmzpVfP1zjluH68DeQhyj.jpg"
      },
      {
        "name": "Zendaya",
        "character": "Chani",
        "profile": "https://image.tmdb.org/t/p/w185/cc5gOrkI2vO1sAWynTjCJ1S9qIn.jpg"
      },
      {
        "name": "Rebecca Ferguson",
        "character": "Jessica",
        "profile": "https://image.tmdb.org/t/p/w185/lJloTOheuQSirSLXNA3JHsrMNfH.jpg"
      },
      {
        "name": "Javier Bardem",
        "character": "Stilgar",
        "profile": "https://image.tmdb.org/t/p/w185/zfRID0jx8DKBluPGU9xtk9sZWUt.jpg"
      },
      {
        "name": "Josh Brolin",
        "character": "Gurney Halleck",
        "profile": "https://image.tmdb.org/t/p/w185/7QpneI3HoZCCDVPyWx3p3t7yeo7.jpg"
      },
      {
        "name": "Austin Butler",
        "character": "Feyd-Rautha",
        "profile": "https://image.tmdb.org/t/p/w185/atdAs4pFGjUQ4m2W8kJYly7N6cC.jpg"
      }
    ]
  },
  {
    "id": "parasite",
    "tmdbId": 496243,
    "category": "movies",
    "format": "movie",
    "title": "Parasite",
    "year": "2019",
    "rating": 8.5,
    "poster": "https://image.tmdb.org/t/p/w500/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/hiKmpZMGZsrkA3cdce8a7Dpos1j.jpg",
    "overview": "All unemployed, Ki-taek's family takes peculiar interest in the wealthy and glamorous Parks for their livelihood until they get entangled in an unexpected incident.",
    "genres": [
      "Comedy",
      "Thriller",
      "Drama"
    ],
    "runtimeMin": 133,
    "releaseStatus": "Released",
    "studio": "Barunson E&A",
    "libraryStatus": "discover",
    "inWatchlist": false,
    "audioLabel": "KR",
    "subtitleLabel": "EN SRT",
    "cast": [
      {
        "name": "Song Kang-ho",
        "character": "Kim Ki-taek",
        "profile": "https://image.tmdb.org/t/p/w185/kBM9UTPYXUA2RNk210DXhztLFns.jpg"
      },
      {
        "name": "Lee Sun-kyun",
        "character": "Park Dong-ik",
        "profile": "https://image.tmdb.org/t/p/w185/nHFBbSFohzOUOvMxPVwe3Es2nJw.jpg"
      },
      {
        "name": "Cho Yeo-jeong",
        "character": "Yeon-kyo",
        "profile": "https://image.tmdb.org/t/p/w185/5MgWM8pkUiYkj9MEaEpO0Ir1FD9.jpg"
      },
      {
        "name": "Choi Woo-shik",
        "character": "Ki-woo",
        "profile": "https://image.tmdb.org/t/p/w185/9mZ9DNopxpCLUjXd0rLd42TLamw.jpg"
      },
      {
        "name": "Park So-dam",
        "character": "Ki-jung",
        "profile": "https://image.tmdb.org/t/p/w185/fGVOikpvivopeATDy6ZzLdKYXDu.jpg"
      },
      {
        "name": "Lee Jung-eun",
        "character": "Moon-gwang",
        "profile": "https://image.tmdb.org/t/p/w185/4r3K47UpSmzZ5t9cyTRRqRl9rdz.jpg"
      }
    ]
  },
  {
    "id": "breakingbad",
    "tmdbId": 1396,
    "category": "tv",
    "format": "tv",
    "title": "Breaking Bad",
    "year": "2008",
    "rating": 9,
    "poster": "https://image.tmdb.org/t/p/w500/anFx9aTOOYqgS3v7x3R84Kz67ly.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
    "overview": "Walter White, a New Mexico chemistry teacher, is diagnosed with Stage III cancer and given a prognosis of only two years left to live. He becomes filled with a sense of fearlessness and an unrelenting desire to secure his family's financial future at any cost as he enters the dangerous world of drugs and crime.",
    "genres": [
      "Drama",
      "Crime"
    ],
    "runtimeMin": 24,
    "episodesCount": 62,
    "seasonsCount": 5,
    "releaseStatus": "Ended",
    "studio": "Sony Pictures Television",
    "libraryStatus": "ready",
    "inWatchlist": true,
    "audioLabel": "EN 5.1",
    "subtitleLabel": "EN SRT (Bazarr)",
    "cast": [
      {
        "name": "Bryan Cranston",
        "character": "Walter White",
        "profile": "https://image.tmdb.org/t/p/w185/kNyTXGkiSP8W4Gs60hF7UoxZnWN.jpg"
      },
      {
        "name": "Aaron Paul",
        "character": "Jesse Pinkman",
        "profile": "https://image.tmdb.org/t/p/w185/8Ac9uuoYwZoYVAIJfRLzzLsGGJn.jpg"
      },
      {
        "name": "Anna Gunn",
        "character": "Skyler White",
        "profile": "https://image.tmdb.org/t/p/w185/adppyeu1a4REN3khtgmXusrapFi.jpg"
      },
      {
        "name": "RJ Mitte",
        "character": "Walter White Jr.",
        "profile": "https://image.tmdb.org/t/p/w185/sNPA92ZrssYhlaB1UA2pWcLD9db.jpg"
      },
      {
        "name": "Dean Norris",
        "character": "Hank Schrader",
        "profile": "https://image.tmdb.org/t/p/w185/mKRrEbsxAX3ro700HsViFArRM7l.jpg"
      },
      {
        "name": "Betsy Brandt",
        "character": "Marie Schrader",
        "profile": "https://image.tmdb.org/t/p/w185/xAnuzyjdMbQq9L1c4JNwXL52Wm4.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "Pilot",
        "overview": "High school chemistry teacher Walter White receives a terminal diagnosis and teams up with former student Jesse Pinkman.",
        "durationMin": 48,
        "airDate": "2008-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 1,
        "number": 2,
        "title": "Cat's in the Bag...",
        "overview": "High school chemistry teacher Walter White receives a terminal diagnosis and teams up with former student Jesse Pinkman.",
        "durationMin": 48,
        "airDate": "2008-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 1,
        "number": 3,
        "title": "...And the Bag's in the River",
        "overview": "High school chemistry teacher Walter White receives a terminal diagnosis and teams up with former student Jesse Pinkman.",
        "durationMin": 48,
        "airDate": "2008-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 1,
        "number": 4,
        "title": "Cancer Man",
        "overview": "High school chemistry teacher Walter White receives a terminal diagnosis and teams up with former student Jesse Pinkman.",
        "durationMin": 48,
        "airDate": "2008-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 1,
        "number": 5,
        "title": "Gray Matter",
        "overview": "High school chemistry teacher Walter White receives a terminal diagnosis and teams up with former student Jesse Pinkman.",
        "durationMin": 48,
        "airDate": "2008-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 1,
        "number": 6,
        "title": "Crazy Handful of Nothinâ€™",
        "overview": "High school chemistry teacher Walter White receives a terminal diagnosis and teams up with former student Jesse Pinkman.",
        "durationMin": 48,
        "airDate": "2008-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 1,
        "number": 7,
        "title": "A No-Rough-Stuff-Type Deal",
        "overview": "High school chemistry teacher Walter White receives a terminal diagnosis and teams up with former student Jesse Pinkman.",
        "durationMin": 48,
        "airDate": "2008-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 1,
        "title": "Seven Thirty-Seven",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 2,
        "title": "Grilled",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 3,
        "title": "Bit by a Dead Bee",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 4,
        "title": "Down",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "progressPct": 47,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 5,
        "title": "Breakage",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 6,
        "title": "Peekaboo",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 7,
        "title": "Negro y Azul",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 8,
        "title": "Better Call Saul",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 9,
        "title": "4 Days Out",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 10,
        "title": "Over",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-10-16",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 11,
        "title": "Mandala",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-11-17",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 12,
        "title": "Phoenix",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-12-18",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 2,
        "number": 13,
        "title": "ABQ",
        "overview": "Walt and Jesse expand their operation across Albuquerque while dealing with Tuco, Saul Goodman, and rising stakes.",
        "durationMin": 47,
        "airDate": "2009-01-19",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT (Bazarr)"
      },
      {
        "season": 3,
        "number": 1,
        "title": "No MÃ¡s",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 2,
        "title": "Caballo sin Nombre",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 3,
        "title": "I.F.T.",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 4,
        "title": "Green Light",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 5,
        "title": "MÃ¡s",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 6,
        "title": "Sunset",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 7,
        "title": "One Minute",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 8,
        "title": "I See You",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 9,
        "title": "Kafkaesque",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 10,
        "title": "Fly",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-10-16",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 11,
        "title": "Abiquiu",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-11-17",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 12,
        "title": "Half Measures",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-12-18",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 3,
        "number": 13,
        "title": "Full Measure",
        "overview": "Gus Fring offers Walter an ultra-clean superlab as the cartel closes in on Hank and Jesse.",
        "durationMin": 47,
        "airDate": "2010-01-19",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 1,
        "title": "Box Cutter",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 2,
        "title": "Thirty-Eight Snub",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 3,
        "title": "Open House",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 4,
        "title": "Bullet Points",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 5,
        "title": "Shotgun",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 6,
        "title": "Cornered",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 7,
        "title": "Problem Dog",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 8,
        "title": "Hermanos",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 9,
        "title": "Bug",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 10,
        "title": "Salud",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-10-16",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 11,
        "title": "Crawl Space",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-11-17",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 12,
        "title": "End Times",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-12-18",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 4,
        "number": 13,
        "title": "Face Off",
        "overview": "A silent war unfolds between Walter White and Gus Fring inside Los Pollos Hermanos.",
        "durationMin": 47,
        "airDate": "2011-01-19",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 1,
        "title": "Live Free or Die",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 2,
        "title": "Madrigal",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 3,
        "title": "Hazard Pay",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 4,
        "title": "Fifty-One",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 5,
        "title": "Dead Freight",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 6,
        "title": "Buyout",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 7,
        "title": "Say My Name",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 8,
        "title": "Gliding Over All",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 9,
        "title": "Blood Money",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 10,
        "title": "Buried",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-10-16",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 11,
        "title": "Confessions",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-11-17",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 12,
        "title": "Rabid Dog",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-12-18",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 13,
        "title": "To'hajiilee",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-01-19",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 14,
        "title": "Ozymandias",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-02-20",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 15,
        "title": "Granite State",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-03-21",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 5,
        "number": 16,
        "title": "Felina",
        "overview": "Heisenberg builds an empire at its peak before everything comes crashing down in the New Mexico desert.",
        "durationMin": 49,
        "airDate": "2012-04-22",
        "still": "https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
        "downloaded": false,
        "watched": false
      }
    ],
    "sizeGB": 24.6,
    "resumeSeason": 2,
    "resumeEpisode": 4,
    "resumeMinutes": 22
  },
  {
    "id": "severance",
    "tmdbId": 95396,
    "category": "tv",
    "format": "tv",
    "title": "Severance",
    "year": "2022",
    "rating": 8.4,
    "poster": "https://image.tmdb.org/t/p/w500/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
    "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious colleague appears outside of work, it begins a journey to discover the truth about their jobs.",
    "genres": [
      "Drama",
      "Mystery",
      "Sci-Fi & Fantasy"
    ],
    "runtimeMin": 48,
    "episodesCount": 19,
    "seasonsCount": 2,
    "releaseStatus": "Returning Series",
    "studio": "Endeavor Content",
    "libraryStatus": "ready",
    "inWatchlist": true,
    "sizeGB": 11.2,
    "audioLabel": "EN 5.1",
    "subtitleLabel": "EN SRT",
    "resumeMinutes": 29,
    "resumeEpisode": 4,
    "cast": [
      {
        "name": "Adam Scott",
        "character": "Mark Scout",
        "profile": "https://image.tmdb.org/t/p/w185/b82C29R6fGiPoqIglQ4lzS6q2YX.jpg"
      },
      {
        "name": "Britt Lower",
        "character": "Helly Riggs",
        "profile": "https://image.tmdb.org/t/p/w185/5XIcTMDSyj7hRICQAcnY9U83ujF.jpg"
      },
      {
        "name": "Tramell Tillman",
        "character": "Seth Milchick",
        "profile": "https://image.tmdb.org/t/p/w185/bEA15zMnkcXlRroYjKrFUWiiK7y.jpg"
      },
      {
        "name": "Zach Cherry",
        "character": "Dylan George",
        "profile": "https://image.tmdb.org/t/p/w185/fT3Wv8ef0Vn0daHWAObCp2Bd4Y.jpg"
      },
      {
        "name": "Patricia Arquette",
        "character": "Harmony Cobel",
        "profile": "https://image.tmdb.org/t/p/w185/jeThSouMatiuRiLkjDvSBLHpmq0.jpg"
      },
      {
        "name": "Jen Tullock",
        "character": "Devon Scout-Hale",
        "profile": "https://image.tmdb.org/t/p/w185/91vck8hZ1VZGV6PTcwFWEEdzGE0.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "Good News About Hell",
        "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious col...",
        "durationMin": 24,
        "airDate": "2022-01-14",
        "still": "https://image.tmdb.org/t/p/w780/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 2,
        "title": "Half Loop",
        "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious col...",
        "durationMin": 24,
        "airDate": "2022-02-14",
        "still": "https://image.tmdb.org/t/p/w780/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 3,
        "title": "In Perpetuity",
        "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious col...",
        "durationMin": 24,
        "airDate": "2022-03-14",
        "still": "https://image.tmdb.org/t/p/w780/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 4,
        "title": "The You You Are",
        "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious col...",
        "durationMin": 24,
        "airDate": "2022-04-14",
        "still": "https://image.tmdb.org/t/p/w780/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": true,
        "watched": false,
        "progressPct": 121,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 5,
        "title": "The Grim Barbarity of Optics and Design",
        "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious col...",
        "durationMin": 24,
        "airDate": "2022-05-14",
        "still": "https://image.tmdb.org/t/p/w780/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 6,
        "title": "Hide and Seek",
        "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious col...",
        "durationMin": 24,
        "airDate": "2022-06-14",
        "still": "https://image.tmdb.org/t/p/w780/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 7,
        "title": "Defiant Jazz",
        "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious col...",
        "durationMin": 24,
        "airDate": "2022-07-14",
        "still": "https://image.tmdb.org/t/p/w780/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 8,
        "title": "What's for Dinner?",
        "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious col...",
        "durationMin": 24,
        "airDate": "2022-08-14",
        "still": "https://image.tmdb.org/t/p/w780/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 9,
        "title": "The We We Are",
        "overview": "Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives. When a mysterious col...",
        "durationMin": 24,
        "airDate": "2022-09-14",
        "still": "https://image.tmdb.org/t/p/w780/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT"
      },
      {
        "season": 2,
        "number": 1,
        "title": "Hello, Ms. Cobel",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 2,
        "title": "Goodbye, Mrs. Selvig",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 3,
        "title": "Who Is Alive?",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 4,
        "title": "Woeâ€™s Hollow",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 5,
        "title": "Trojanâ€™s Horse",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 6,
        "title": "Attila",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 7,
        "title": "Chikhai Bardo",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 8,
        "title": "Sweet Vitriol",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 9,
        "title": "The After Hours",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 10,
        "title": "Cold Harbor",
        "overview": "Mark and the MDR team face the aftermath of the Overtime Contingency while uncovering Cold Harbor.",
        "durationMin": 52,
        "airDate": "2025-10-16",
        "still": "https://image.tmdb.org/t/p/w1280/ixgFmf1X59PUZam2qbAfskx2gQr.jpg",
        "downloaded": false,
        "watched": false
      }
    ],
    "resumeSeason": 1
  },
  {
    "id": "andor",
    "tmdbId": 83867,
    "category": "tv",
    "format": "tv",
    "title": "Andor",
    "year": "2022",
    "rating": 8.3,
    "poster": "https://image.tmdb.org/t/p/w500/khZqmwHQicTYoS7Flreb9EddFZC.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
    "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyrannical Galactic Empire. He embarks on a path that is destined to turn him into a rebel hero.",
    "genres": [
      "Sci-Fi & Fantasy",
      "Action & Adventure",
      "War & Politics"
    ],
    "runtimeMin": 48,
    "episodesCount": 24,
    "seasonsCount": 2,
    "releaseStatus": "Ended",
    "studio": "Lucasfilm Ltd.",
    "libraryStatus": "saved",
    "inWatchlist": true,
    "audioLabel": "EN",
    "subtitleLabel": "EN SRT",
    "cast": [
      {
        "name": "Diego Luna",
        "character": "Cassian Andor",
        "profile": "https://image.tmdb.org/t/p/w185/qwbjcyDN37OHiln4a6P4LP31o7F.jpg"
      },
      {
        "name": "Anton Lesser",
        "character": "Major Partagaz",
        "profile": "https://image.tmdb.org/t/p/w185/x0lmqgkmphvOCSTHk2oxsaxA9Ra.jpg"
      },
      {
        "name": "Muhannad Bhaier",
        "character": "Wilmon",
        "profile": "https://image.tmdb.org/t/p/w185/5hn7WeXi6wguwxTPTSmcmzHAs9.jpg"
      },
      {
        "name": "Stellan SkarsgÃ¥rd",
        "character": "Luthen Rael",
        "profile": "https://image.tmdb.org/t/p/w185/mW7xmtGV4y79kQGn0zkKVGDMAmw.jpg"
      },
      {
        "name": "Denise Gough",
        "character": "Dedra Meero",
        "profile": "https://image.tmdb.org/t/p/w185/wWcby4ARYqr8d92ZdjyQcfaiJBW.jpg"
      },
      {
        "name": "Kyle Soller",
        "character": "Syril Karn",
        "profile": "https://image.tmdb.org/t/p/w185/rLzduQpYJnZJKkXv3jRc7MDHwoI.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "Episode 1",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-01-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 2,
        "title": "Episode 2",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-02-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 3,
        "title": "Episode 3",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-03-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 4,
        "title": "Episode 4",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-04-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 5,
        "title": "Episode 5",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-05-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 6,
        "title": "Episode 6",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-06-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 7,
        "title": "Episode 7",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-07-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 8,
        "title": "Episode 8",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-08-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 9,
        "title": "Episode 9",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-09-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 10,
        "title": "Episode 10",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-10-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 11,
        "title": "Episode 11",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-11-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 12,
        "title": "Episode 12",
        "overview": "In an era filled with danger, deception and intrigue, Cassian Andor will discover the difference he can make in the struggle against the tyr...",
        "durationMin": 24,
        "airDate": "2022-12-14",
        "still": "https://image.tmdb.org/t/p/w780/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 1,
        "title": "Season 2 Â· Episode 1",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 2,
        "title": "Season 2 Â· Episode 2",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 3,
        "title": "Season 2 Â· Episode 3",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 4,
        "title": "Season 2 Â· Episode 4",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 5,
        "title": "Season 2 Â· Episode 5",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 6,
        "title": "Season 2 Â· Episode 6",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 7,
        "title": "Season 2 Â· Episode 7",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 8,
        "title": "Season 2 Â· Episode 8",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 9,
        "title": "Season 2 Â· Episode 9",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 10,
        "title": "Season 2 Â· Episode 10",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-10-16",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 11,
        "title": "Season 2 Â· Episode 11",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-11-17",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 12,
        "title": "Season 2 Â· Episode 12",
        "overview": "Cassian Andor moves deeper into the growing Rebellion across the four years leading into Rogue One.",
        "durationMin": 46,
        "airDate": "2025-12-18",
        "still": "https://image.tmdb.org/t/p/w1280/ajztm40qDPqMONaSJhQ2PaNe2Xd.jpg",
        "downloaded": false,
        "watched": false
      }
    ]
  },
  {
    "id": "shogun",
    "tmdbId": 126308,
    "category": "tv",
    "format": "tv",
    "title": "ShÅgun",
    "year": "2024",
    "rating": 8.4,
    "poster": "https://image.tmdb.org/t/p/w500/7O4iVfOMQmdCSxhOg1WnzG1AgYT.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
    "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the Council of Regents unite against him, when a mysterious European ship is found marooned in a nearby fishing village.",
    "genres": [
      "Drama",
      "War & Politics"
    ],
    "runtimeMin": 48,
    "episodesCount": 10,
    "seasonsCount": 1,
    "releaseStatus": "Returning Series",
    "studio": "FX Productions",
    "libraryStatus": "discover",
    "inWatchlist": false,
    "audioLabel": "JP / EN",
    "subtitleLabel": "EN SRT",
    "cast": [
      {
        "name": "Hiroyuki Sanada",
        "character": "Yoshii Toranaga",
        "profile": "https://image.tmdb.org/t/p/w185/SOwDxhGnRccP2lAtssQ7TxCzOe.jpg"
      },
      {
        "name": "Cosmo Jarvis",
        "character": "John Blackthorne",
        "profile": "https://image.tmdb.org/t/p/w185/1kgghZ558CxZCJip5ufO6BAqUGp.jpg"
      },
      {
        "name": "Anna Sawai",
        "character": "Toda Mariko",
        "profile": "https://image.tmdb.org/t/p/w185/6uFaCOupDTPRnTiedveTUvjOikC.jpg"
      },
      {
        "name": "Tadanobu Asano",
        "character": "Kashigi Yabushige",
        "profile": "https://image.tmdb.org/t/p/w185/3CBpfGRcPq1jEeYr51TiOiNbZzT.jpg"
      },
      {
        "name": "Takehiro Hira",
        "character": "Ishido Kazunari",
        "profile": "https://image.tmdb.org/t/p/w185/f8UK7xqwkfpIZiECcDgc0AErkj6.jpg"
      },
      {
        "name": "Tommy Bastow",
        "character": "Father Martin Alvito",
        "profile": "https://image.tmdb.org/t/p/w185/dIQcrDm9dZqc98Ca6Em67x5ivba.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "Episode 1",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-01-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 2,
        "title": "Episode 2",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-02-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 3,
        "title": "Episode 3",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-03-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 4,
        "title": "Episode 4",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-04-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 5,
        "title": "Episode 5",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-05-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 6,
        "title": "Episode 6",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-06-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 7,
        "title": "Episode 7",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-07-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 8,
        "title": "Episode 8",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-08-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 9,
        "title": "Episode 9",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-09-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 1,
        "number": 10,
        "title": "Episode 10",
        "overview": "In Japan in the year 1600, at the dawn of a century-defining civil war, Lord Yoshii Toranaga is fighting for his life as his enemies on the ...",
        "durationMin": 24,
        "airDate": "2024-10-14",
        "still": "https://image.tmdb.org/t/p/w780/bwSmgmd90hCWwqOKQYTEraeOZhJ.jpg",
        "downloaded": false,
        "watched": false
      }
    ]
  },
  {
    "id": "arcane",
    "tmdbId": 94605,
    "category": "tv",
    "format": "tv",
    "title": "Arcane",
    "year": "2021",
    "rating": 8.7,
    "poster": "https://image.tmdb.org/t/p/w500/87C0wecB8bHb1PsrKBI4kJiEkgV.jpg",
    "backdrop": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
    "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing convictions.",
    "genres": [
      "Animation",
      "Action & Adventure",
      "Sci-Fi & Fantasy"
    ],
    "runtimeMin": 48,
    "episodesCount": 18,
    "seasonsCount": 2,
    "releaseStatus": "Ended",
    "studio": "Fortiche Production",
    "libraryStatus": "ready",
    "inWatchlist": false,
    "sizeGB": 9.6,
    "audioLabel": "EN 5.1",
    "subtitleLabel": "EN SRT",
    "resumeMinutes": 18,
    "resumeEpisode": 6,
    "cast": [
      {
        "name": "Hailee Steinfeld",
        "character": "Vi (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/qDInsG0cxWNxS1X4t59TBZ5S6x5.jpg"
      },
      {
        "name": "Ella Purnell",
        "character": "Jinx (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/jqrYg35GHuMGwGqEVUthqTLQnay.jpg"
      },
      {
        "name": "Kevin Alejandro",
        "character": "Jayce (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/bh4aQqP7kJzL2Ls9tj5OmhsBlqi.jpg"
      },
      {
        "name": "Toks Olagundoye",
        "character": "Mel Medarda (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/2tKnfTA0gh6QnTcHb18hj8o70uG.jpg"
      },
      {
        "name": "Harry Lloyd",
        "character": "Viktor (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/qZSf6OzRpDaZdOCX6pynSRp6jVV.jpg"
      },
      {
        "name": "Katie Leung",
        "character": "Caitlyn (voice)",
        "profile": "https://image.tmdb.org/t/p/w185/9gztOAk27dpZVspSJpb27ek7LlT.jpg"
      }
    ],
    "episodes": [
      {
        "season": 1,
        "number": 1,
        "title": "Welcome to the Playground",
        "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing c...",
        "durationMin": 24,
        "airDate": "2021-01-14",
        "still": "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 2,
        "title": "Some Mysteries Are Better Left Unsolved",
        "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing c...",
        "durationMin": 24,
        "airDate": "2021-02-14",
        "still": "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 3,
        "title": "The Base Violence Necessary for Change",
        "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing c...",
        "durationMin": 24,
        "airDate": "2021-03-14",
        "still": "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 4,
        "title": "Happy Progress Day!",
        "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing c...",
        "durationMin": 24,
        "airDate": "2021-04-14",
        "still": "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 5,
        "title": "Everybody Wants to Be My Enemy",
        "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing c...",
        "durationMin": 24,
        "airDate": "2021-05-14",
        "still": "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": true,
        "watched": true,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 6,
        "title": "When These Walls Come Tumbling Down",
        "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing c...",
        "durationMin": 24,
        "airDate": "2021-06-14",
        "still": "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": true,
        "watched": false,
        "progressPct": 75,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 7,
        "title": "The Boy Savior",
        "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing c...",
        "durationMin": 24,
        "airDate": "2021-07-14",
        "still": "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 8,
        "title": "Oil and Water",
        "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing c...",
        "durationMin": 24,
        "airDate": "2021-08-14",
        "still": "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT"
      },
      {
        "season": 1,
        "number": 9,
        "title": "The Monster You Created",
        "overview": "Amid the stark discord of twin cities Piltover and Zaun, two sisters fight on rival sides of a war between magic technologies and clashing c...",
        "durationMin": 24,
        "airDate": "2021-09-14",
        "still": "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": true,
        "watched": false,
        "subtitles": "EN SRT"
      },
      {
        "season": 2,
        "number": 1,
        "title": "Heavy Is the Crown",
        "overview": "Piltover and Zaun spiral toward total war as Jinx, Vi, Caitlyn, and Viktor face the true cost of the Arcane.",
        "durationMin": 42,
        "airDate": "2024-01-07",
        "still": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 2,
        "title": "Watch It All Burn",
        "overview": "Piltover and Zaun spiral toward total war as Jinx, Vi, Caitlyn, and Viktor face the true cost of the Arcane.",
        "durationMin": 42,
        "airDate": "2024-02-08",
        "still": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 3,
        "title": "Finally Got the Name Right",
        "overview": "Piltover and Zaun spiral toward total war as Jinx, Vi, Caitlyn, and Viktor face the true cost of the Arcane.",
        "durationMin": 42,
        "airDate": "2024-03-09",
        "still": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 4,
        "title": "Paint the Town Blue",
        "overview": "Piltover and Zaun spiral toward total war as Jinx, Vi, Caitlyn, and Viktor face the true cost of the Arcane.",
        "durationMin": 42,
        "airDate": "2024-04-10",
        "still": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 5,
        "title": "Blisters and Bedrock",
        "overview": "Piltover and Zaun spiral toward total war as Jinx, Vi, Caitlyn, and Viktor face the true cost of the Arcane.",
        "durationMin": 42,
        "airDate": "2024-05-11",
        "still": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 6,
        "title": "The Message Hidden Within the Pattern",
        "overview": "Piltover and Zaun spiral toward total war as Jinx, Vi, Caitlyn, and Viktor face the true cost of the Arcane.",
        "durationMin": 42,
        "airDate": "2024-06-12",
        "still": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 7,
        "title": "Pretend Like Itâ€™s the First Time",
        "overview": "Piltover and Zaun spiral toward total war as Jinx, Vi, Caitlyn, and Viktor face the true cost of the Arcane.",
        "durationMin": 42,
        "airDate": "2024-07-13",
        "still": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 8,
        "title": "Killing Is a Cycle",
        "overview": "Piltover and Zaun spiral toward total war as Jinx, Vi, Caitlyn, and Viktor face the true cost of the Arcane.",
        "durationMin": 42,
        "airDate": "2024-08-14",
        "still": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": false,
        "watched": false
      },
      {
        "season": 2,
        "number": 9,
        "title": "The Dirt Under Your Nails",
        "overview": "Piltover and Zaun spiral toward total war as Jinx, Vi, Caitlyn, and Viktor face the true cost of the Arcane.",
        "durationMin": 42,
        "airDate": "2024-09-15",
        "still": "https://image.tmdb.org/t/p/w1280/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg",
        "downloaded": false,
        "watched": false
      }
    ]
  }
];

export const MOCK_RELEASES: Record<'anime' | 'movie', ReleaseCandidate[]> = {
  "anime": [
    {
      "id": "r1",
      "title": "[MTBB] Season 1 (BD 1080p HEVC 10-bit Opus) [Dual-Audio]",
      "indexer": "Nyaa.si",
      "quality": "Bluray-1080p",
      "sizeGB": 20.6,
      "seeders": 189,
      "score": 1400,
      "tags": [
        "BD Tier 01",
        "10bit",
        "Dual-Audio",
        "EN ASS"
      ],
      "recommended": true
    },
    {
      "id": "r2",
      "title": "[LYS1TH3A] Complete S01 (BD 1080p HEVC 10-bit) [Dual-Audio]",
      "indexer": "Nyaa.si",
      "quality": "Bluray-1080p",
      "sizeGB": 18.4,
      "seeders": 120,
      "score": 1250,
      "tags": [
        "BD Tier 01",
        "10bit",
        "Dual-Audio"
      ]
    },
    {
      "id": "r3",
      "title": "[MiniMTBB] Season 1 (BD 1080p x265) [Compact]",
      "indexer": "Nyaa.si",
      "quality": "Bluray-1080p",
      "sizeGB": 3.7,
      "seeders": 59,
      "score": -200,
      "tags": [
        "Compact",
        "10bit",
        "EN ASS"
      ]
    },
    {
      "id": "r4",
      "title": "[SubsPlease] Season 1 Batch (1080p WEB-DL)",
      "indexer": "Nyaa.si",
      "quality": "WEBDL-1080p",
      "sizeGB": 8.9,
      "seeders": 84,
      "score": 620,
      "tags": [
        "WEB Tier 01",
        "EN ASS"
      ]
    }
  ],
  "movie": [
    {
      "id": "m1",
      "title": "1080p.BluRay.DD5.1.x264-BHDStudio",
      "indexer": "The Pirate Bay",
      "quality": "Bluray-1080p",
      "sizeGB": 6.8,
      "seeders": 92,
      "score": 1750,
      "tags": [
        "HD Bluray Tier 02",
        "AC3 5.1"
      ],
      "recommended": true
    },
    {
      "id": "m2",
      "title": "1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb",
      "indexer": "The Pirate Bay",
      "quality": "WEBDL-1080p",
      "sizeGB": 5.1,
      "seeders": 67,
      "score": 1700,
      "tags": [
        "WEB Tier 01",
        "AMZN"
      ]
    },
    {
      "id": "m3",
      "title": "1080p.BluRay.x264.AAC5.1-[YTS.MX]",
      "indexer": "YTS",
      "quality": "Bluray-1080p",
      "sizeGB": 2.1,
      "seeders": 214,
      "score": -200,
      "tags": [
        "Compact",
        "Fast Seeds"
      ]
    }
  ]
};

export const MOCK_SCHEDULE: ScheduleEvent[] = [
  {
    "id": "sc1",
    "mediaId": "frieren",
    "title": "Frieren: Beyond Journey's End",
    "category": "anime",
    "subtitle": "S02E01 Â· New Season Premiere",
    "dateLabel": "Fri, Dec 12 Â· 17:00",
    "countdown": "In 2d 20h",
    "poster": "https://image.tmdb.org/t/p/w500/dqZENchTd7lp5zht7BdlqM7RBhD.jpg",
    "monitored": true
  },
  {
    "id": "sc2",
    "mediaId": "dandadan",
    "title": "DAN DA DAN",
    "category": "anime",
    "subtitle": "S01E11 Â· First Love",
    "dateLabel": "Thu, Dec 11 Â· 18:00",
    "countdown": "In 1d 21h",
    "poster": "https://image.tmdb.org/t/p/w500/6qfZAOEUFIrbUH3JvePclx1nXzz.jpg",
    "monitored": true
  },
  {
    "id": "sc3",
    "mediaId": "severance",
    "title": "Severance",
    "category": "tv",
    "subtitle": "S02E05 Â· Trojan's Horse",
    "dateLabel": "Fri, Dec 12 Â· 03:00",
    "countdown": "In 2d 6h",
    "poster": "https://image.tmdb.org/t/p/w500/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg",
    "monitored": true
  },
  {
    "id": "sc4",
    "mediaId": "dune2",
    "title": "Dune: Part Two (Director's Cut)",
    "category": "movies",
    "subtitle": "Digital Release",
    "dateLabel": "Mon, Dec 15",
    "countdown": "In 5d",
    "poster": "https://image.tmdb.org/t/p/w500/6izwz7rsy95ARzTR3poZ8H6c5pp.jpg",
    "monitored": false
  },
  {
    "id": "sc5",
    "mediaId": "yurucamp",
    "title": "Laid-Back Camp",
    "category": "anime",
    "subtitle": "Special OVA Â· Winter Camp",
    "dateLabel": "Sun, Dec 21 Â· 16:00",
    "countdown": "In 11d",
    "poster": "https://image.tmdb.org/t/p/w500/m6R8gI3brohD6izeVCXFmuGeV2m.jpg",
    "monitored": false
  }
];

export const INITIAL_SERVICES: ServiceHealth[] = [
  {
    "id": "gluetun",
    "name": "Gluetun VPN",
    "role": "ProtonVPN WireGuard Killswitch",
    "status": "healthy",
    "detail": "Zurich, Switzerland Â· 212.104.214.167 Â· Port 56445",
    "metric": "MTU 1320 Â· 25s"
  },
  {
    "id": "qbit",
    "name": "qBittorrent",
    "role": "Torrent Client (VPN Only)",
    "status": "healthy",
    "detail": "Connected Â· 355 DHT nodes Â· 1Ã— auto-move enabled",
    "metric": "27.2 MB/s"
  },
  {
    "id": "jellyfin",
    "name": "Jellyfin Engine",
    "role": "NVENC Transcoding & Library DB",
    "status": "healthy",
    "detail": "v12.4.0 Â· 4 libraries Â· 0 errors",
    "metric": "NVENC Ready"
  },
  {
    "id": "prowlarr",
    "name": "Prowlarr",
    "role": "Indexer Manager (min 5 seeds)",
    "status": "healthy",
    "detail": "3 active indexers synced (Nyaa.si, TPB, YTS)",
    "metric": "Full Sync"
  },
  {
    "id": "sonarr",
    "name": "Sonarr",
    "role": "Anime & TV Automation",
    "status": "healthy",
    "detail": "[Anime] 1080p & [TV] 1080p Â· Jellyfin naming",
    "metric": "2 active"
  },
  {
    "id": "radarr",
    "name": "Radarr",
    "role": "Movies & Anime Movies",
    "status": "healthy",
    "detail": "[Movies] 1080p & [Anime] 1080p Â· auto-route",
    "metric": "4 movies"
  },
  {
    "id": "bazarr",
    "name": "Bazarr",
    "role": "Automatic English Subtitles",
    "status": "healthy",
    "detail": "6 free providers Â· skips embedded .ass subs",
    "metric": "SignalR Live"
  },
  {
    "id": "mpv",
    "name": "MPV + Syncplay Bridge",
    "role": "Direct Local Playback & IPC Sync",
    "status": "healthy",
    "detail": "ModernZ mpv.exe Â· Tailscale Syncplay room ready",
    "metric": "IPC Active"
  }
];
