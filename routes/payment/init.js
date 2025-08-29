const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const axios = require('axios');
const dotenv = require('dotenv');
dotenv.config();

const Product = require('../../models/Product');
const Order = require('../../models/Order');
const Cart = require('../../models/Cart'); // Ensure this exists
const authenticateToken = require('../../middlewares/checkLog');
const getUser = require('../../middlewares/getUser');

// ==========================
// INITIATE PAYMENT
// ==========================
router.post('/init', authenticateToken, getUser, async (req, res) => {
  try {
    const { email, items: rawItems } = req.body;
    console.log("cart from init route", rawItems);

    if (!rawItems || (Array.isArray(rawItems) && rawItems.length === 0)) {
      req.flash('error', 'Your cart is empty.');
      return res.redirect('/cart');
    }

    const parsedItems = Array.isArray(rawItems)
      ? rawItems.map(i => JSON.parse(i))
      : [JSON.parse(rawItems)];

    const userId = req.user._id;
    const reference = uuidv4();
    let totalAmount = 0;

    for (const item of parsedItems) {
      const { productId, quantity } = item;

      const product = await Product.findById(productId).populate('owner');
      if (!product) {
        req.flash('error', 'One of the products no longer exists.');
        return res.redirect('/cart');
      }

      if (product.isSold || product.quantity < quantity) {
        req.flash('error', `${product.title} is sold out or not enough stock.`);
        return res.redirect('/cart');
      }

      if (product.owner._id.equals(userId)) {
        req.flash('error', 'You cannot buy your own product.');
        return res.redirect('/cart');
      }

      totalAmount += product.price * quantity;

      await Order.create({
        buyer: userId,
        seller: product.owner._id,
        product: product._id,
        quantity,
        amount: product.price * quantity,
        reference,
        status: 'pending',
      });
    }

    const BASE_URL = process.env.BASE_URL;
    const paystackResponse = await axios.post(
      'https://api.paystack.co/transaction/initialize',
      {
        email,
        amount: totalAmount * 100, // Convert to kobo
        reference,
        callback_url: `${BASE_URL}/payments/verify`
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json'
        }
      }
    );

    const authUrl = paystackResponse.data.data.authorization_url;
    return res.redirect(authUrl);
  } catch (err) {
    console.error('Payment Init Error:', err);
    req.flash('error', 'Payment initialization failed.');
    return res.redirect('/cart');
  }
});



router.get('/verify', async (req, res) => {
  try {
    const { reference } = req.query;

    const verifyResponse = await axios.get(
      `https://api.paystack.co/transaction/verify/${reference}`,
      {
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`
        }
      }
    );

    const status = verifyResponse.data.data.status;

    const orders = await Order.find({ reference, status: 'pending' });

    if (!orders.length) {
      req.flash('error_msg', 'Orders not found or already processed.');
      return res.redirect('/user');
    }

    if (status === 'success') {
      for (const order of orders) {
        const product = await Product.findById(order.product);

        if (product && product.quantity >= order.quantity) {
          product.quantity -= order.quantity;
          if (product.quantity === 0) product.isSold = true;
          await product.save();

          order.status = 'completed';
          await order.save();
        } else {
          order.status = 'cancelled';
          await order.save();
        }
      }

      // 🧹 Clean up cart
      await Cart.deleteMany({ buyer: orders[0].buyer });

      req.flash('success_msg', 'Payment successful! Orders placed.');
    } else {
      // ❌ Payment Failed
      await Order.updateMany({ reference, status: 'pending' }, { status: 'cancelled' });
      req.flash('error_msg', 'Payment failed or cancelled.');
    }

    return res.redirect('/user');
  } catch (err) {
    console.error('Cart Verify Error:', err);
    req.flash('error_msg', 'Transaction verification failed.');
    return res.redirect('/user');
  }
});

module.exports = router;
