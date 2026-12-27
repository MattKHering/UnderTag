import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import scanner as s


class Tests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        config = patch.object(s, "DB", str(Path(folder.name)/"test.db"))
        config.start()
        self.addCleanup(config.stop)
        s.setup()
        self.db = s.connect()
        self.addCleanup(self.db.close)

    def observe(self, stamp, price):
        s.observe(self.db, ("a","Meh","Notebook","https://meh.com/","",1,price), stamp)

    def test_baseline(self):
        self.observe(1,500)
        self.observe(2,500)
        self.assertEqual(s.history(self.db,"a"),[[1,500]])
        self.assertFalse(s.snapshot(self.db)["alerts"])

    def test_drop_and_match(self):
        for t,p in enumerate([500,400,400,600,400]):
            self.observe(t,p)
        self.assertEqual([r["reason"] for r in s.snapshot(self.db)["alerts"]],["Matched low","New low"])
        stats = s.stats(s.history(self.db,"a"),10)
        self.assertEqual((stats["low"],stats["previous"],stats["high"]),(400,600,600))

    def test_watch(self):
        self.db.execute("insert into rules values(1,'note',450,0)")
        self.observe(1,400)
        self.observe(2,400)
        self.observe(3,425)
        self.assertEqual(len(s.snapshot(self.db)["alerts"]),1)

    def test_prices(self):
        self.assertEqual(s.headline("Laptop $1,099.99"),109999)
        for title in ["Save $40", "$50 off", "$5 to $9", "$10/mo", "no price"]:
            self.assertIsNone(s.headline(title))

    def test_woot(self):
        offer = dict(OfferId='id',Title='Book',SalePrice=dict(Minimum=4,Maximum=4),
                     Url='https://woot.com',StartDate='2026-01-01T00:00:00Z',IsSoldOut=False)
        def parse():
            return list(s.unpack("Woot",s.json.dumps(dict(Items=[offer]))))
        self.assertEqual(parse()[0][-1],400)
        offer["IsSoldOut"]=True
        self.assertEqual(parse(),[])

    def test_backfill(self):
        self.observe(1700000000,300)
        self.db.commit()
        path = Path(s.DB+'.csv')
        path.write_text('id,date,usd\na,2020-03-01T12:00:00Z,4.25\n')
        s.backfill(path)
        self.assertEqual(s.history(self.db,"a")[0][1],425)

    def test_unpriced(self):
        self.observe(1,300)
        self.observe(2,None)
        self.assertIsNone(s.snapshot(self.db)["items"][0]["price"])

    def test_rss(self):
        xml=b'<rss><channel><item><title>Item $4</title><link>https://slickdeals.net/f/123-slug</link><pubDate>Sun, 27 Dec 2026 17:11:29 +0000</pubDate></item></channel></rss>'
        row=next(s.unpack("Slickdeals",xml))
        self.assertEqual((row[0],row[-1]),("123",400))
