from importlib.util import find_spec
from pathlib import Path
import tempfile
import unittest

from figure_model import Device, Figure, Note
from figure_png import export_png


@unittest.skipUnless(find_spec("PIL"), "PNG export requires Pillow")
class PngExportTest(unittest.TestCase):
    def test_wired_figure_exports_as_tightly_cropped_600_dpi_png(self):
        from PIL import Image, ImageOps

        resistor = Device("resistor", (0, 0), "R_1")
        capacitor = Device("capacitor", (7, 6), "C_1", rotation=1)
        ground = Device("ground", (7, 10))
        input_port = Device("port", (-5, 0), "V_IN")
        output_port = Device("port", (11, 0), "V_OUT")
        figure = Figure(devices=[resistor, capacitor, ground, input_port, output_port])
        figure.add_wire([input_port.at, resistor.pins[0]])
        figure.add_wire([resistor.pins[1], output_port.at])
        figure.add_wire([(7, 0), capacitor.pins[0]])
        figure.add_wire([capacitor.pins[1], ground.at])

        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "figure.png"
            export_png(figure, output)
            with Image.open(output) as image:
                self.assertEqual(image.format, "PNG")
                self.assertAlmostEqual(image.info["dpi"][0], 600, places=1)
                self.assertGreater(image.width, 900)
                self.assertGreater(image.height, 600)
                self.assertEqual(ImageOps.invert(image).getbbox(), (17, 17, image.width - 17, image.height - 17))

    def test_label_only_export_includes_text_wider_than_its_anchor_bounds(self):
        from PIL import Image

        figure = Figure(notes=[Note((0, 0), "A_LABEL = 100 uA", arrow=True)])
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "label.png"
            export_png(figure, output)
            with Image.open(output) as image:
                self.assertGreater(image.width, 400)
