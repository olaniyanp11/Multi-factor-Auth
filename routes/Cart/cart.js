const express = require('express');
const router = express.Router();
const Cart = require('../../models/Cart');
const Product = require('../../models/Product');
const Order = require('../../models/Order');
const authenticateToken = require('../../middlewares/checkLog');
const getUser = require('../../middlewares/getUser');
const { v4: uuidv4 } = require('uuid');
const axios = require('axios');
const dotenv = require('dotenv');
dotenv.config();

// GET: View Cart
router.get('/', authenticateToken, getUser, async (req, res) => {
  try {
    const cartItems = await Cart.find({ buyer: req.user._id })
      .populate('product')
      .populate('seller');
      console.log(cartItems)
    res.render('cart', {
      title: 'Cart Items',
      cartItems,
      user: req.user,
    });
  } catch (err) {
    console.error(err);
    req.flash('error', 'Failed to fetch cart items');
    res.redirect('/dashboard');
  }
});

// POST: Add to Cart
router.post('/add/:productId', authenticateToken, async (req, res) => {
  try {
    const buyerId = req.user.userId;
    const productId = req.params.productId;
    const quantity = parseInt(req.body.quantity) || 1;

    const product = await Product.findById(productId);
    if (!product) {
      req.flash('error', 'Product not found.');
      return res.redirect('back');
    }

    if (product.quantity < quantity) {
      req.flash('error', 'Insufficient product quantity.');
      return res.redirect('back');
    }

    const existing = await Cart.findOne({ buyer: buyerId, product: productId });
    if (existing) {
      existing.quantity += quantity;
      await existing.save();
    } else {
      await Cart.create({
        buyer: buyerId,
        product: productId,
        seller: product.owner,
        quantity,
      });
    }

    req.flash('success', 'Product added to cart.');
    res.redirect('/cart');
  } catch (err) {
    console.error(err);
    req.flash('error', 'Failed to add item to cart.');
    res.redirect('back');
  }
});

// POST: Remove Item from Cart
router.post('/remove/:itemId', authenticateToken, async (req, res) => {
  try {
    await Cart.findOneAndDelete({ _id: req.params.itemId, buyer: req.user.userId });
    req.flash('success', 'Item removed from cart.');
    res.redirect('/cart');
  } catch (err) {
    console.error(err);
    req.flash('error', 'Failed to remove item.');
    res.redirect('/cart');
  }
});



module.exports = router;
