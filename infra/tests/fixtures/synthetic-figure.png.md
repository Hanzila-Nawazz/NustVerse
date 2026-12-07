# Synthetic image scoring fixture

The PNG is a 224×224 torso illustration drawn with solid geometric shapes and a blurred edge. It uses
no source photograph or person. The packaged local model scores it at approximately 0.272. The live
test temporarily sets the image hold threshold to 0.20, verifies the score and rejection through
Kong, and restores the prior setting. The fixture exercises the image hold path at that threshold.
